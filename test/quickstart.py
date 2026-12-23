"""Run both booking quickstarts as a guest against installed SDKs."""

from subprocess import PIPE, run
from sys import executable

for command in (["node", "booking.mts"], [executable, "booking.py"]):
    for answer, expected in [
        ("Approve\n", "executed | 4 guests | writes 1"),
        ("Reject\n", "rejected | 2 guests | writes 0"),
        ("\n", "pending | 2 guests | writes 0"),
        ("", "pending | 2 guests | writes 0"),
        ("yes\n", "pending | 2 guests | writes 0"),
    ]:
        result = run(command, input=answer, text=True, stdout=PIPE, check=True, timeout=15)
        lines = result.stdout.splitlines()
        assert lines[0] == "Access denied | previews 0 | writes 0", lines
        assert lines[1] == "pending | 2 guests | writes 0", lines
        assert lines[2:4] == ["Change tonight’s booking?", "2 guests ($100) to 4 guests ($200)"], lines
        assert lines[4].startswith("Expires "), lines
        assert lines[5] == "Type Approve or Reject", lines
        assert lines[-1] == expected, (command, answer, lines)
