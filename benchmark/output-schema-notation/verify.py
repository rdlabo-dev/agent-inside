import copy
import hashlib
from collections import defaultdict

from analyze import compact, index, raw


def verify(name):
    refs = {}
    by_model = defaultdict(set)
    for r in raw(name):
        t = index[r["key"]]
        assert t["expected"] == r["expected"] and t["needs"] == r["needs"]
        s = r["steps"][0]
        body = copy.deepcopy(s["first"])
        assert hashlib.sha256(compact(body).encode()).hexdigest() == s["hash"]
        assert len(body["tools"]) == len(t["defs"])
        for d, tool in zip(t["defs"], body["tools"]):
            assert tool["name"] == d["name"]
            assert tool["description"] == d["description"] + "\nOutput: " + d["hints"][r["arm"]]
            tool["description"] = d["description"]
        assert refs.setdefault(r["key"], body) == body
        for step in r["steps"]:
            by_model[r["arm"]].add(step["model"])
            assert 0 <= (step["cached"] or 0) <= step["input"]
            assert 0 <= (step["reasoning"] or 0) <= step["output"]
        valid = [c["name"] for c in r["calls"] if c["valid"]]
        assert r["success"] == (
            (r.get("answer") or "").strip() == t["expected"]
            and set(t["needs"]) <= set(valid)
            and len(valid) == len(r["calls"])
        )
    print(name, len(refs), dict(by_model))


if __name__ == "__main__":
    verify("pilot")
    verify("main")
