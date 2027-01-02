import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from analysis import factor, factorial, interval, plain_log, relaxed, same_type
from stats import check_ids
from tau.unions import classify, projections


class Analysis(unittest.TestCase):
    def test_log(self):
        with TemporaryDirectory() as d:
            path = Path(d) / "input.jsonl"
            path.write_text('{"id":"照会\u2028記事"}\n', encoding="utf-8")
            rows = plain_log(path)
            plan = ["照会" + chr(8232) + "記事"]
            check_ids(rows, plan)
            for invalid in [rows + rows, [], [{"id": "other"}]]:
                with self.assertRaises(ValueError):
                    check_ids(invalid, plan)
        self.assertTrue(same_type(76, 76.0))
        self.assertFalse(same_type(True, 1))
        self.assertFalse(same_type(76, "76"))

    def test_factors(self):
        effects = dict(factorial())
        self.assertEqual(len(effects), 7)
        for name, weights in effects.items():
            self.assertEqual(sum(weights.values()), 0)
            self.assertEqual(sum(weights[k] * v[2] for k, v in factor.items()), int(name == "T"))
        self.assertEqual(sum(w * factor[k][0] * factor[k][2] for k, w in effects["A*T"].items()), 1)

    def test_clusters(self):
        self.assertEqual(interval([0, 100], ["x", "x"]), [None] * 4)
        self.assertEqual(interval([0, 0, 100, 100], ["x", "x", "y", "y"])[:2], [0, 100])

    def test_exact_identifiers(self):
        t = dict(group=4, exp=2, expected="00,01")
        self.assertTrue(relaxed(t, " 00, 01 "))
        self.assertFalse(relaxed(t, "01,00"))
        self.assertFalse(relaxed(t, "0,1"))
        self.assertTrue(relaxed(dict(group=9, exp=3, expected="42"), "42.00"))

    def test_branches(self):
        s = {
            "anyOf": [
                {"type": "string"},
                {"type": "object", "properties": {"error": {"type": "string"}}, "required": ["error"]},
            ]
        }
        self.assertEqual(classify(s), "success/error")
        for arm, value in projections(s).items():
            self.assertEqual("error" in value, arm != "U5")
