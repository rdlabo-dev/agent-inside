"""Check published scores, costs and request changes with Python 3. Run this script [directory].

Deltas subtract B0 on this sample only, including failures. Full covers agent,
simulator and judges. Known input includes cached tokens. Unknown usage and
internal provider retries prevent an invoice calculation. Never add bridge,
service and conversation time together. They overlap. Only retained message
times are available per task when a bridge message cannot be linked.
"""

import csv
import json
import math
import sys
from collections import Counter
from pathlib import Path
from statistics import mean, median

HERE = Path(__file__).resolve().parent


def check(folder):
    arms = json.loads((HERE.parent / "commitments/arms.lock.json").read_text())["arms"]
    manifest = json.loads((HERE / "manifest.json").read_text())
    cells = manifest["cells"]
    expected_ids = {(d, str(task)) for d, cell in cells.items() for task in cell["canonical_task_ids"]}
    if not __debug__:
        sys.exit("Run without -O")

    def read(name):
        with (folder / (name + ".csv")).open(newline="") as stream:
            rows = list(csv.DictReader(stream))
        assert {r["arm"] for r in rows} == set(arms), name
        return rows

    def index(rows):
        keys = {(r["domain"], r["canonical_id"]): r for r in rows}
        assert keys.keys() == expected_ids and len(rows) == len(expected_ids)
        assert all(r["trial"] == str(manifest["trials"][0]) for r in rows)
        return keys

    tables = list(map(read, ("outcomes", "usage", "trials", "task-costs", "arm-costs", "activation", "tau-actions")))
    reference, output = {}, []
    for arm in arms:
        [out], usage, trials, costs, [summary], requests, actions = [[r for r in t if r["arm"] == arm] for t in tables]
        cases, work = index(trials), index(costs)
        assert cases.keys() == work.keys()
        assert len(cases) == int(summary["tasks"]) == int(out["expected_trials"])
        if arm == "B0":
            baseline = cases
        assert cases.keys() == baseline.keys()
        status = Counter(r["status"] for r in costs)
        for s in ("scored", "missing", "error", "unscored"):
            assert status.pop(s, 0) == int(out[s + "_trials"])
        assert not status

        rewards = {d: [] for d in cells}
        pairs = []
        for k, t in cases.items():
            c = work[k]
            assert bool(t["reward"]) == (c["status"] == "scored")
            assert t["baseline"] == baseline[k]["reward"]
            if t["reward"]:
                value = float(t["reward"])
                assert 0 <= value <= 1
                rewards[k[0]].append(value)
                if t["baseline"]:
                    pairs.append(value - float(t["baseline"]))
            assert t["agent_calls"] == c["agent_calls"]
            assert sum(int(t[r + "_calls"]) for r in ("agent", "user", "judge")) == int(c["full_calls"])
        assert [int(out[k]) for k in ("paired", "gains", "losses")] == [
            len(pairs),
            sum(x > 0 for x in pairs),
            sum(x < 0 for x in pairs),
        ]
        complete = all(rewards.values()) and int(out["unscored_trials"]) == int(out["missing_trials"]) == 0
        assert str(complete) == out["complete"] and bool(out["score"]) == complete
        if complete:
            assert math.isclose(float(out["score"]), mean(map(mean, rewards.values())))

        # The three catalogs supply no table declarations. Only the opening can change.
        [agent] = [r for r in usage if r["role"] == "agent"]
        assert sum(int(r["calls"]) for r in requests) == int(agent["calls"])
        assert sum(int(r["calls"]) for r in requests if r["edited"] == "1") == int(agent["edited"])
        assert sum(int(r["calls"]) for r in requests if r["http"] != "200") == int(agent["failed"])
        for r in requests:
            omit = r["step"] == "first" and arm.startswith("P-")
            assert int(r["edited"]) == omit and int(r["deltaBytes"]) == (-44 if omit else 0)
            assert r["plans"] == r["displays"] == r["fallback"] == "0"
        [total] = [r for r in actions if r["domain"] == "all"]
        parts = [r for r in actions if r["domain"] != "all"]
        assert {r["domain"] for r in parts} == cells.keys()
        for name in total.keys() - {"arm", "domain"}:
            assert int(total[name]) == sum(int(r[name]) for r in parts)
        for r in parts:
            values = rewards[r["domain"]]
            assert int(r["scored"]) == len(values)
            assert int(r["reward_one"]) == sum(abs(x - 1) <= 1e-6 for x in values)

        roles = {r["role"] for r in usage}
        assert len(roles) == len(usage) and {"agent", "user", "judge_assertions", "judge_communicate"} <= roles
        assert sum(int(t["edits"]) for t in trials) == sum(int(r["edited"]) for r in usage)
        for role in ("agent", "user", "judge"):
            assert sum(int(t[role + "_calls"]) for t in trials) == sum(
                int(r["calls"]) for r in usage if r["role"].split("_")[0] == role
            )
        for r in usage:
            assert 0 <= int(r["cache_known"]) <= int(r["input_known"])
            assert all(0 <= int(r[k]) <= int(r["calls"]) for k in ("usage_unknown", "failed"))
        for scope in ("agent", "full"):
            rows = [r for r in usage if scope == "full" or r["role"] == "agent"]
            metrics = {}
            for k in ("calls", "failed", "usage_unknown", "input_known", "output_known", "service_ms"):
                field = scope + "_" + k
                parse = float if k == "service_ms" else int
                metrics[k] = round(sum(parse(r[k]) for r in rows), 3)
                assert all(c[field] or int(c[scope + "_calls"]) == 0 for c in costs)
                assert metrics[k] == round(sum(parse(c[field] or 0) for c in costs), 3), (arm, field)
                if k != "service_ms":
                    assert metrics[k] == int(summary[field]), (arm, field)
            metrics["total_known"] = metrics["input_known"] + metrics["output_known"]
            metrics["gate_wait_ms"] = round(sum(float(r["gate_wait_ms"]) for r in rows), 3)
            if arm == "B0":
                reference[scope] = metrics
            delta = {
                "delta_" + k: round(metrics[k] - reference[scope][k], 3) for k in ("calls", "total_known", "service_ms")
            }
            output.append(dict(arm=arm, scope=scope, **metrics, **delta))

        assert out["agent_steps"] == summary["timed_messages"]
        bridge = float(summary["bridge_ms"])
        assert abs(bridge - 1000 * float(out["agent_seconds"])) <= 0.501
        linked = int(summary["unlinked_messages"]) == int(summary["unmatched_saved"]) == 0
        assert all(c["agent_ms"] == (c["retained_agent_ms"] if linked else "") for c in costs)
        if not int(summary["unmatched_saved"]):
            # Allow 0.0005 ms of rounding per task and two rounded sums.
            retained = sum(float(c["retained_agent_ms"] or 0) for c in costs)
            assert abs(bridge - retained - float(summary["unlinked_ms"])) <= 0.0005 * (len(costs) + 2) + 1e-6
        for field in ("agent_ms", "retained_agent_ms", "retained_wall_ms", "agent_service_ms"):
            v = sorted(float(c[field]) for c in costs if c[field])
            assert len(v) == int(summary[field + "_n"])
            p50 = round(median(v), 3) if v else None
            p95 = v[math.ceil(len(v) * 0.95) - 1] if v else None
            for p, expected in (("p50", p50), ("p95", p95)):
                actual = summary[field + "_" + p]
                assert (float(actual) if actual else None) == expected, (arm, field, p)
    return output


if __name__ == "__main__":
    data = check(Path(sys.argv[1]) if len(sys.argv) > 1 else HERE)
    writer = csv.DictWriter(sys.stdout, fieldnames=data[0], lineterminator="\n")
    writer.writeheader()
    writer.writerows(data)
