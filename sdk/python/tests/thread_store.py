"""Scoped host fixtures for durable conversation tests."""

from contextlib import asynccontextmanager
from copy import deepcopy

from agent_inside import Agent


class PendingJournal:
    saved = None
    loads = 0

    def load(self):
        self.loads += 1
        return self.saved

    def pending(self, record):
        self.saved = deepcopy(record)
        return True

    def cancel(self, expected, replacement):
        if self.saved != expected:
            return False
        self.saved = replacement
        return True

    def preview(self, name, args):
        return {"summary": name, "revision": "v1", "changes": {"selection": {"after": args or name}}}

    def claim(self, record):
        assert self.saved == {**record, "state": "pending"}
        self.saved = record
        return dict(claimed=record, authorized=True, valid=True, revision="v1")


def memory_store(factory=PendingJournal):
    records, journals = {}, {}

    @asynccontextmanager
    async def store(scope, key):
        class Row:
            async def load(self):
                return deepcopy(records.get((scope, key)))

            async def save(self, snapshot):
                records[scope, key] = deepcopy(snapshot)

            def journal(self, run_id):
                identity = (scope, key, run_id)
                if identity not in journals:
                    journals[identity] = factory()
                return journals[identity]

        yield Row()

    store.records = records
    store.journals = journals
    return store


def action_thread(model, tools, *, store=None):
    return Agent(model, tools=tools).threads(store or memory_store(), version="1").thread(scope="owner")
