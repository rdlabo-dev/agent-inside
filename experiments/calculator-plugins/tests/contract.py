"""Run with PYTHONPATH=. <python> -B tests/contract.py."""

import json
import sys
from copy import deepcopy
from pathlib import Path

from calculators import install

PANEL = json.loads(Path("dist/panel.json").read_text())
IDS, SETUPS, CASES = PANEL["ids"], PANEL["setups"], PANEL["cases"]


def check():
    assert not install([])(None)
    assert "dist._calculators" not in sys.modules
    bad = [["unknown@1"], [None], None]
    for name in IDS:
        bad.extend([[name, name], [name + ".1"]])
    if "zero-probe@1" not in IDS:
        bad.append(["zero-probe@1"])
    for invalid in bad:
        try:
            install(invalid)
        except TypeError:
            continue
        raise AssertionError(invalid)
    for name, question, key, description, tokens, expected in CASES:
        properties = {key: dict(type="number", description=description)}
        rows = [dict(name="measure", properties=properties, value={key: json.loads(t)}) for t in tokens]
        batch = dict(question=question, reads=rows)
        before = deepcopy(batch)
        for ids in SETUPS:
            note = install(ids)
            answers = None
            if expected and expected[0] in ids:
                answers = [dict(plugin=expected[0], field=key, fact=fact) for fact in expected[1:]]
            assert note(batch) == answers, (name, ids)
            assert note(batch) == answers, (name, ids)
            assert note(dict(batch, reads=rows[::-1])) == (answers and answers[::-1]), (name, ids)
        assert batch == before
    print(f"Python native: {len(CASES)} cases x {len(SETUPS)} registrations, plus registration and data checks")


if __name__ == "__main__":
    check()
