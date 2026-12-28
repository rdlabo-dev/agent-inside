#!/usr/bin/env python3
"""Opt-in read-only Responses API evaluation using the offline fixture."""

import argparse
import json
import os
import statistics
import subprocess
import sys
import time
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
API = "https://api.openai.com/v1/responses"
INSTRUCTIONS = (
    "Call exactly one lookup. Reply with its raw scalar value only, with no units or quotes. If unsure, reply UNKNOWN."
)


def fixture():
    data = subprocess.check_output(
        ["cargo", "run", "--quiet", "--release", "--bin", "schema_compress_eval", "--", "--json"], cwd=ROOT
    )
    return json.loads(data)["cases"]


def tools(cases, variant):
    out = []
    for case in cases:
        value = case["result"][case["field"]]
        kind = "number" if isinstance(value, (int, float)) else "string"
        description = f"Returns {{{case['field']}: {kind}}}."
        if field_description := case["descriptions"][variant]:
            description += f" {field_description}"
        out.append(
            {
                "type": "function",
                "name": case["tool"],
                "description": description,
                "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
                "strict": True,
            }
        )
    return out


def request(key, payload):
    response = Request(
        API,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {key}"},
        method="POST",
    )
    with urlopen(response, timeout=90) as stream:
        return json.load(stream)


def run_trial(query, cases, case, variant, model, repetition):
    start = time.perf_counter()
    row = {"variant": variant, "case": case["tool"], "repetition": repetition, "correct": False, "calls": 0}
    usage = []
    try:
        response = query(
            {
                "model": model,
                "instructions": INSTRUCTIONS,
                "input": case["question"],
                "tools": tools(cases, variant),
                "parallel_tool_calls": False,
                "store": True,
            }
        )
        row["calls"] += 1
        usage.append(response.get("usage"))
        calls = [item for item in response["output"] if item["type"] == "function_call"]
        row["selected"] = [call["name"] for call in calls]
        if len(calls) != 1:
            row["outcome"] = "expected_one_call"
        else:
            call = calls[0]
            selected = next((c for c in cases if c["tool"] == call["name"]), None)
            if selected is None or json.loads(call["arguments"]) != {}:
                row["outcome"] = "invalid_call"
            else:
                response = query(
                    {
                        "model": model,
                        "instructions": INSTRUCTIONS,
                        "previous_response_id": response["id"],
                        "input": [
                            {
                                "type": "function_call_output",
                                "call_id": call["call_id"],
                                "output": json.dumps(selected["result"]),
                            }
                        ],
                        "store": True,
                    }
                )
                row["calls"] += 1
                usage.append(response.get("usage"))
                answer = "".join(
                    part["text"]
                    for item in response["output"]
                    if item["type"] == "message"
                    for part in item["content"]
                    if part["type"] == "output_text"
                ).strip()
                row["answer"] = answer
                row["correct"] = selected is case and answer == case["answer"]
                row["outcome"] = "answered"
    except (KeyError, OSError, ValueError, TypeError) as error:
        row["error"] = str(error)
        row["outcome"] = "error"
    row["seconds"] = time.perf_counter() - start
    for kind in ("input_tokens", "output_tokens", "total_tokens"):
        row[kind] = (
            sum(u[kind] for u in usage)
            if row["outcome"] != "error"
            and usage
            and all(u is not None and isinstance(u.get(kind), int) for u in usage)
            else None
        )
    return row


def report(rows, variants):
    print("Variant         Accuracy        Input avg   Output avg    Total avg (usage N)    E2E seconds")
    for variant in variants:
        trials = [r for r in rows if r["variant"] == variant]
        known = [r for r in trials if all(r[k] is not None for k in ("input_tokens", "output_tokens", "total_tokens"))]
        means = [
            f"{statistics.fmean(r[k] for r in known):.1f}" if known else "-"
            for k in ("input_tokens", "output_tokens", "total_tokens")
        ]
        correct = sum(r["correct"] for r in trials)
        e2e = statistics.fmean(r["seconds"] for r in trials)
        print(
            f"{variant:<15} {correct:>2}/{len(trials):<2} ({correct / len(trials):6.1%})"
            f"{means[0]:>12}{means[1]:>13}{means[2]:>13} ({len(known):>3}) {e2e:>12.3f}"
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--live", action="store_true", help="perform billable network calls; otherwise validate fixtures offline"
    )
    parser.add_argument("--model", help="provider model ID (required with --live)")
    parser.add_argument("--repetitions", type=int, default=1)
    parser.add_argument("--output", type=Path, default=ROOT / "target" / "schema-live.jsonl")
    args = parser.parse_args()
    if args.repetitions < 1:
        parser.error("--repetitions must be positive")
    if args.live and (not args.model or not os.environ.get("OPENAI_API_KEY")):
        parser.error("--live requires --model and OPENAI_API_KEY")
    cases = fixture()
    variants = list(cases[0]["descriptions"])
    for variant in variants:
        assert len(tools(cases, variant)) == len(cases)
    if not args.live:
        print(f"Dry run: {len(cases)} questions × {len(variants)} encodings; no requests sent")
        return
    if args.output.exists():
        parser.error(f"refusing to overwrite {args.output}")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    key = os.environ["OPENAI_API_KEY"]

    def query(payload):
        return request(key, payload)

    rows = []
    with args.output.open("x", encoding="utf-8") as stream:
        for repetition in range(args.repetitions):
            for index, case in enumerate(cases):
                shift = (index + repetition) % len(variants)
                for variant in variants[shift:] + variants[:shift]:
                    row = run_trial(query, cases, case, variant, args.model, repetition + 1)
                    rows.append(row)
                    stream.write(json.dumps({"model": args.model, **row}) + "\n")
                    stream.flush()
    report(rows, variants)
    print(f"Raw attempts: {args.output}")


if __name__ == "__main__":
    try:
        main()
    except (OSError, subprocess.CalledProcessError, ValueError) as error:
        sys.exit(str(error))
