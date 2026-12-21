"""One locked row, a business receipt and no host-side operation state machine."""

import unittest
from contextlib import asynccontextmanager
from copy import deepcopy

from agent_inside import Agent, tool
from test_journeys import Model


class HostBoundary(unittest.IsolatedAsyncioTestCase):
    async def test_replay_claim_checks_receipt_without_repeating_dispatch(self):
        rows, writes, checks = {}, [], []

        @asynccontextmanager
        async def store(key):
            class Row:
                async def load(self):
                    return deepcopy(rows.get(key))

                async def save(self, snapshot):
                    rows[key] = deepcopy(snapshot)

            yield Row()

        def preview(n: int):
            return dict(summary="Save?", revision="1", changes={"count": {"after": n}})

        def lookup(*, idempotency_key, context):
            checks.append((idempotency_key, context))
            if context == "offline":
                return {"status": "unknown"}
            return {"status": "completed", "text": "saved"}

        @tool(preview=preview, reconcile=lookup)
        def change(n: int, *, expected_version, idempotency_key):
            """Change the count."""
            writes.append((n, expected_version, idempotency_key))
            raise ConnectionError

        def connect(model=None):
            return Agent(model, tools=[change], storage=store, version="1")

        thread = connect(Model({"calls": [{"name": "change", "args": {"n": 4}}]})).thread()
        pending = await thread.run("change to 4")
        decision = dict(interrupt_id=pending.interrupt.id, approved=True)
        with self.assertRaises(ConnectionError):
            await thread.resume(**decision)
        restored = connect().thread(id=thread.id)
        self.assertEqual((await restored.resume(interrupt_id="other", approved=True)).error_code, "invalid_request")
        self.assertFalse(checks)
        unresolved = await restored.resume(**decision, context="offline")
        self.assertEqual(unresolved.error_code, "thread_conflict")
        result = await restored.resume(**decision, context="fresh")
        self.assertEqual(result.text, "saved")
        self.assertEqual(result.action_status, "completed")
        self.assertEqual(checks, [(pending.run_id, "offline"), (pending.run_id, "fresh")])
        self.assertEqual(writes, [(4, "1", pending.run_id)])
        self.assertEqual((await restored.resume(**decision)).finish_reason, "completed")
        self.assertEqual(len(checks), 2)
