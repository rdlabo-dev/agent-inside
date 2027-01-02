import unittest

from analyze import Counter, classify, pairs, raw, trial


class Analysis(unittest.TestCase):
    def test_no_inferred_cause(self):
        self.assertEqual(classify({}, {"id": "wrong"}, "R3", True), set())
        self.assertEqual(classify({}, {"id": 30}, "0030", True), {"T3", "T6", "T7"})
        self.assertEqual(classify({}, {"id": [1]}, 1, True), {"S1", "S7", "T6"})

    def test_usage_and_retry(self):
        r = next(
            x for x in raw("pilot") if x["success"] and len(x["calls"]) == 2 and x["calls"][-1]["name"] == "resolve"
        )
        before = trial(r, Counter())
        self.assertEqual(before["retries"], 0)
        self.assertEqual(before["handoff"], 1)
        self.assertEqual(before["total"], sum(x["input"] + x["output"] for x in r["steps"]))
        s = next(x for x in r["steps"] if x["proposals"])
        r["steps"].append(s)
        after = trial(r, Counter())
        self.assertEqual(after["retries"], 1)
        self.assertEqual(after["retry_tokens"], s["input"] + s["output"])
        self.assertEqual(after["first_success"], 0)

    def test_clusters(self):
        rows = [trial(r, Counter()) for r in raw("pilot")]
        results = list(pairs("test", rows + [dict(x, rep=2) for x in rows]))
        self.assertEqual(len(results), 10)
        for r in results:
            self.assertEqual(r["clusters"], 4)
            self.assertEqual(r["blocks"], 8)
            self.assertEqual(r["both"] + r["neither"] + r["flips"], 8)
            self.assertEqual(r["success"], (r["gain"] - r["loss"]) / 8)
