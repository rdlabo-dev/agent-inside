"""A fresh process per request. One private directory per guest and booking."""

import json
import os
import sqlite3
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory

node = ["node", "test/worker.mjs"]
python = [sys.executable, "-B", "test/worker.py"]

scenarios = (
    "claim",
    "boundary",
    "before-save",
    "after-save",
    "conversation",
    "cancelled",
    "approve",
    "decline",
    "lost",
    "unconfirmed",
    "changed",
    "revoked",
)


def check(scenario):
    for sdk, command, decision_host in [
        ("TypeScript", node, node),
        ("Python", python, python),
        ("TS → Python → TS", node, python),
        ("Python → TS → Python", python, node),
    ]:
        if scenario == "boundary" and command == decision_host:
            continue
        if command != decision_host and scenario not in ("lost", "changed", "boundary"):
            continue
        with TemporaryDirectory() as tmp:
            db = sqlite3.connect(Path(tmp) / "app.db", isolation_level=None)
            db.executescript("""
                CREATE TABLE cancelled (key TEXT PRIMARY KEY);
                CREATE TABLE attempts (id INTEGER PRIMARY KEY);
                CREATE TABLE booking (version INTEGER PRIMARY KEY, guests INTEGER, receipt TEXT UNIQUE);
                CREATE TRIGGER prevent_cancelled BEFORE INSERT ON booking
                WHEN EXISTS (SELECT 1 FROM cancelled WHERE key = NEW.receipt)
                BEGIN SELECT RAISE(ABORT, 'Operation cancelled'); END;
                INSERT INTO booking VALUES (1, 2, NULL);
            """)

            def request(mode, *ids, code=0, command=command, decision_host=decision_host):
                if mode in ("approve", "lost", "decline", "stale"):
                    command = decision_host
                result = subprocess.run(
                    [*command, tmp, mode, *ids],
                    env={**os.environ, "PYTHONPATH": "examples/storage"},
                    capture_output=True,
                    text=True,
                )
                assert result.returncode == code, (mode, result.stderr, result.stdout)
                if code == 0:
                    return json.loads(result.stdout)

            def ask(
                thread,
                question,
                tool=None,
                guests=None,
                expected_history=None,
                reply=None,
                price_only=False,
                host=command,
                **extra,
            ):
                args = {"guests": guests} if guests else {}
                script = {
                    **extra,
                    "question": question,
                    "args": args,
                    "tool": tool,
                    "historyContains": expected_history,
                    "priceOnly": price_only,
                }
                if reply:
                    script["reply"] = reply
                result = request("ask", thread, json.dumps(script), command=host)
                assert not thread or result[0] == thread
                return result

            def snapshot(thread, db=db):
                row = db.execute(
                    "SELECT state, version FROM agent_inside_threads WHERE user_id='guest' AND thread_id=?", (thread,)
                ).fetchone()
                assert row is not None
                return row

            def transcript(thread, db=db):
                rows = db.execute(
                    "SELECT content FROM agent_inside_messages WHERE thread_id=? ORDER BY message_id",
                    (thread,),
                )
                return [row[0] for row in rows]

            if scenario == "claim":
                # Reject a false completion after a read and save only the corrected reply.
                corrected = "There are two guests."
                thread, text = ask("", "How many guests?", "booking", reply="Booked!", correction=corrected)
                assert text == corrected
                history = transcript(thread)
                assert history == ["How many guests?", corrected]
                assert db.execute("SELECT count(*) FROM attempts").fetchone() == (0,)
                # Measure model accuracy separately when the reviewer also makes a mistake.
                thread, text = ask(thread, "How many guests?", "booking", reply="Booked!")
                history = transcript(thread)
                assert db.execute("SELECT count(*) FROM attempts").fetchone() == (0,)
                assert request("restore", thread) == text
                _, current = ask(thread, "Check again.", "booking", expected_history=text)
                assert current == {"guests": 2, "totalJPY": 10000}
                assert json.loads(request("restore", thread)) == current
                assert db.execute("SELECT count(*) FROM attempts").fetchone() == (0,)
                print(
                    sdk,
                    "false completion after read",
                    {"displayed": text == "Booked!", "saved": "Booked!" in history[1::2]},
                )
                db.close()
                continue
            if scenario == "boundary":
                thread, _ = ask("", "First-marker", reply="ok")
                for n in range(2, 33):
                    ask(thread, f"Turn-{n}.", reply="ok")
                ask(thread, "Turn-33.", expected_history="First-marker", reply="ok", host=decision_host)
                ask(thread, "Turn-34.", expected_history="First-marker", reply="ok")
                _, price = ask(thread, "Compare prices for one to five.", "tables", 5, compare=True, price_only=True)
                assert price == 25000 and transcript(thread)[-1] == "25000"
                _, button, changes = ask(
                    thread, "Compare prices for one to four and change to four.", "update", 4, compare=True
                )
                assert db.execute("SELECT count(*) FROM attempts").fetchone() == (0,)
                assert request("restore-revoked", thread) == "thread_conflict"
                assert request("restore", thread, command=decision_host) == [button, changes]
                assert request("decline", thread, button) == "rejected"
                ask(thread, "Continue.", expected_history="Action declined.", reply="Second-marker")
                for n in range(16):
                    ask(thread, str(n) + "x" * 900, reply="ok")
                ask(thread, "16" + "x" * 900, expected_history="Second-marker", reply="ok")
                ask(thread, "Now?", absent="Second-marker", expected_history="16xxx", reply="ok", host=decision_host)
                assert db.execute("SELECT count(*) FROM attempts").fetchone() == (0,)
                db.close()
                print(sdk, scenario, "passed")
                continue
            if scenario == "conversation":
                thread, reply = ask("", "I want a table.", reply="How many guests?")
                assert reply == "How many guests?"
                _, four = ask(thread, "Four.", "tables", 4, reply)
                assert four == {"times": ["19:00", "20:00"], "totalJPY": 20000}, four
                _, five = ask(thread, "And five?", "tables", 5, "Four.")
                assert five == {"times": ["20:00"], "totalJPY": 25000}, five
                question = "What if I changed my booking to four?"
                _, quote = ask(thread, question, "tables", 4, "And five?")
                assert "revision" not in quote and quote["totalJPY"] == 20000, quote
                assert json.loads(request("restore", thread)) == quote
                assert db.execute("SELECT count(*) FROM attempts").fetchone() == (0,)
                _, button, changes = ask(thread, "Go ahead.", "update", 4, question)
                assert changes["totalJPY"]["after"] == quote["totalJPY"]
            else:
                thread, price = ask("", "A table for four tonight?", "tables", 4, price_only=True)
                assert price == 20000
                controls = {"approvalTimeoutMs": 120_000} if scenario == "changed" else {}
                _, button, changes = ask(thread, "Change my 19:00 booking to four.", "update", 4, **controls)

            assert changes == {
                "guests": {"before": 2, "after": 4},
                "totalJPY": {"before": 10000, "after": 20000},
            }

            pending = snapshot(thread)
            assert request("restore", thread) == [button, changes]
            assert snapshot(thread) == pending
            assert db.execute("SELECT guests FROM booking").fetchall() == [(2,)]
            if scenario == "lost":
                request("lost", thread, button, code=86)
                claimed = snapshot(thread)
                print(sdk, "pending bytes", len(pending[0].encode()), "claimed bytes", len(claimed[0].encode()))
                action = json.loads(claimed[0])["action"]
                assert set(action) == {"state", "id", "name", "toolId"}
                assert action["toolId"] == "booking.update"
                assert action["state"] == "claimed"
                assert request("restore-revoked", thread) == "thread_conflict"
                status, recovered_id = request("restore", thread)
                assert status == "outcome_unknown" and recovered_id == button
                assert request("stale", thread, button) == "blocked"
                assert snapshot(thread) == claimed
                # Only the application can confirm the committed change after a crash.
                assert db.execute("SELECT guests FROM booking WHERE receipt=?", (recovered_id,)).fetchone() == (4,)
            elif scenario == "before-save":
                request(scenario, thread, button, code=85)
                assert snapshot(thread) == pending
                assert request("restore", thread) == [button, changes]
                assert request("decline", thread, button) == "rejected"
            elif scenario == "after-save":
                request(scenario, thread, button, code=85)
                assert request("restore", thread) == ["outcome_unknown", button]
                assert request("stale", thread, button) == "blocked"
            elif scenario == "unconfirmed":
                request("unconfirmed", thread, button, code=86)
                unresolved = snapshot(thread)
                assert request("restore", thread) == ["outcome_unknown", button]
                assert snapshot(thread) == unresolved
            elif scenario == "cancelled":
                request("cancelled", thread, button, code=86)
                assert request("restore", thread) == ["outcome_unknown", button]
                # A delayed original dispatch must still be unable to commit.
                try:
                    db.execute("INSERT INTO booking VALUES (2,4,?)", (button,))
                except sqlite3.IntegrityError as error:
                    assert "Operation cancelled" in str(error)
                else:
                    raise AssertionError("Cancelled write committed after recovery")
                assert request("restore", thread) == ["outcome_unknown", button]
                assert request("stale", thread, button) == "blocked"
                # The service has fenced the old operation. Collect new approval on a fresh thread.
                thread, fresh, terms = ask("", "Change to four again.", "update", 4)
                assert fresh != button and terms == changes
                assert db.execute("SELECT count(*) FROM attempts").fetchone() == (1,)
                assert request("approve", thread, fresh) == "executed"
            elif scenario == "conversation":
                assert request("approve", thread, button) == "executed"
            elif scenario == "changed":
                db.execute("INSERT INTO booking VALUES (2,3,NULL)")
                start = time.time_ns() // 1_000_000
                fresh, revised = request("approve", thread, button)
                expires = json.loads(snapshot(thread)[0])["action"]["expires"]
                assert start + 120_000 <= expires <= time.time_ns() // 1_000_000 + 120_000
                assert request("stale", thread, button) == "blocked"
                assert fresh != button and revised["guests"] == {"before": 3, "after": 4}
                assert request("restore", thread) == [fresh, revised]
                assert request("decline", thread, fresh) == "rejected"
            elif scenario == "revoked":
                assert request("revoked", thread, button) == "blocked"
            elif scenario == "approve":
                with ThreadPoolExecutor(max_workers=2) as clicks:
                    replies = [clicks.submit(request, "approve", thread, button) for _ in range(2)]
                    assert sorted(reply.result() for reply in replies) in (
                        ["executed", "executed"],
                        ["conflict", "executed"],
                    )
                history = transcript(thread)
                for question in ("A table for four tonight?", "Change my 19:00 booking to four."):
                    assert question in json.dumps(history), history
            else:
                assert request("decline", thread, button) == "rejected"
                assert request("decline", thread, button) == "rejected"
            if scenario not in ("revoked", "unconfirmed", "after-save", "lost"):
                expected = "rejected" if scenario in ("before-save", "decline", "changed") else "executed"
                receipt = snapshot(thread)
                assert request("restore", thread) == expected
                assert snapshot(thread) == receipt
                if scenario == "approve":
                    # A damaged notes column must not hide a committed receipt or its original dialogue.
                    for notes in ('{"messageId":2,"summary":"incomplete"}', "{"):
                        db.execute(
                            "UPDATE agent_inside_threads SET compression=? WHERE user_id='guest' AND thread_id=?",
                            (notes, thread),
                        )
                        assert request("restore", thread) == expected
                        assert snapshot(thread) == receipt
            if scenario in ("approve", "conversation"):
                expected_history = "Go ahead." if scenario == "conversation" else "Change my 19:00 booking to four."
                _, current = ask(
                    thread, "What is the final total?", "booking", expected_history=expected_history, absent=button
                )
                assert current == {"guests": 4, "totalJPY": 20000}, current
            attempts = (
                2 if scenario == "cancelled" else int(scenario in ("approve", "lost", "unconfirmed", "conversation"))
            )
            assert db.execute("SELECT count(*) FROM attempts").fetchone() == (attempts,)
            writes = int(scenario in ("approve", "lost", "conversation", "cancelled"))
            assert db.execute("SELECT count(receipt) FROM booking").fetchone() == (writes,)
            assert db.execute("SELECT guests FROM booking ORDER BY version DESC LIMIT 1").fetchone() == (
                (4 if writes else 3 if scenario == "changed" else 2),
            )
            db.close()
            print(sdk, scenario, "passed")


# Each scenario owns its databases.
with ThreadPoolExecutor(max_workers=4) as pool:
    list(pool.map(check, scenarios))
