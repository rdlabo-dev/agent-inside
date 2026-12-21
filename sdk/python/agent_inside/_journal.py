"""Bind approval decisions to the exact stored action."""

import hashlib
import json
import time
import uuid
from copy import deepcopy

from ._contracts import Interrupt
from ._turn import Turn, approval_ttl_ms, can_expire, resume_decision
from ._utils import _invoke, _wire


class _ThreadError(Exception):
    """An expected conversation outcome, distinct from errors raised by host callbacks."""

    def __init__(self, code):
        super().__init__(code)
        self.code = code


async def _cancel_record(journal, record, state):
    return await _invoke(journal.cancel, deepcopy(record), deepcopy({**record, "state": state})) is True


def _authorization(stage, record):
    """Encode a host-confirmed approval or claim for the shared runtime."""
    return {stage: record, "authorized": True, "valid": True, "revision": record["previewResult"]["revision"]}


def _fingerprint(record):
    # Compare the exact offer across saves, including a separately stored journal.
    data = json.dumps(record, sort_keys=True, allow_nan=False, separators=(",", ":"))
    return hashlib.sha256(data.encode()).hexdigest()


def _matching_key(action, record):
    if record:
        key = _fingerprint({**record, "state": "pending"})
        if key in (action.get("pending"), action.get("next_pending")):
            return key
    return None


async def _expire_offer(journal, action, record):
    if not action.get("pending"):
        # A failed first offer cannot have been approved. Reserve its ID atomically.
        cancelled = dict(operation=action["run_id"], question=action["question"], state="cancelled")
        if record is None:
            return await _invoke(journal.cancel, None, cancelled) is True
        if record == cancelled:
            return True
    if not isinstance(record, dict) or record.get("operation") != action["run_id"] or not _matching_key(action, record):
        return False
    state = record.get("state")
    deadline = action.get("expires_at")
    if type(deadline) is not int or not isinstance(state, str) or not can_expire(state, deadline, _now_ms()):
        return False
    # Cancellation may have committed before the conversation save failed.
    return state in ("cancelled", "declined") or (
        state == "pending" and await _cancel_record(journal, record, "cancelled")
    )


def _now_ms():
    return time.time_ns() // 1_000_000


class _LockedJournal:
    """Single writer under the conversation lock. Persist the claim before dispatch."""

    def __init__(self, action, save):
        self._action = action
        self._save = save

    def load(self):
        return deepcopy(self._action.get("record"))

    async def _replace(self, expected, record):
        if self._action.get("record") != expected:
            return False
        self._action["record"] = deepcopy(record)
        await self._save()
        return True

    cancel = _replace

    async def pending(self, record):
        old = self._action.get("record")
        if old and old["state"] != "pending":
            return False
        # The offer and its interrupt ID commit together in Thread._finish.
        self._action["record"] = deepcopy(record)
        return True

    async def claim(self, record):
        if not await self._replace({**record, "state": "pending"}, record):
            return False
        return _authorization("claimed", record)

    def preview(self, name, args):
        raise ValueError("Supply a tool preview or an application journal")

    def reconcile(self, call):
        return {"status": "unknown"}


class _ActionJournal:
    """Check the record actually consumed by the turn. Keep host writes atomic."""

    def __init__(self, journal, action, save, decision):
        self._decision = decision
        self._journal = journal
        self._action = action
        self._save = save

    def __getattr__(self, name):
        return getattr(self._journal, name)

    def select(self, key):
        # A decision belongs to this occurrence, even if an older quote returns.
        # Keep its ID stable only while the same pending record stays current.
        if self._action["pending"] != key:
            self._action.update(pending=key, interrupt_id=self._action["next_id"])
        self._action.pop("next_pending", None)
        self._action.pop("next_id", None)

    def _expired(self):
        deadline = self._action.get("expires_at")
        return type(deadline) is not int or _now_ms() >= deadline

    def check_deadline(self):
        if self._expired():
            raise _ThreadError("thread_conflict")

    def public_interrupt(self, record):
        self.check_deadline()
        preview = json.loads(Turn.public_preview(_wire(record["previewResult"])))
        return Interrupt(self._action["interrupt_id"], preview, self._action["expires_at"])

    async def claim(self, record):
        self.check_deadline()
        receipt = await _invoke(self._journal.claim, record)
        self.check_deadline()
        return receipt

    def approve(self, pending):
        # The scoped decision, loaded record and freshly recomputed preview
        # must agree. The host rechecks authority and expiry at atomic claim.
        if not self._decision or not self._decision[1] or _fingerprint(pending) != self._action["pending"]:
            return False
        return _authorization("approved", pending)

    async def load(self):
        saved = await _invoke(self._journal.load)
        if not self._decision:
            if saved is not None:
                raise _ThreadError("thread_conflict")
            return None
        key = _matching_key(self._action, saved)
        if key is None:
            raise _ThreadError("thread_conflict")
        # An exact retry after dispatch can only enter Rust receipt reconciliation.
        approved = self._decision[1]
        matches = key == self._action["pending"]
        if saved["state"] == "claimed" and approved and matches:
            return saved
        action = resume_decision(saved["state"], approved, matches, self._expired(), False)
        if action not in ("approve", "decline", "acknowledge"):
            raise _ThreadError("thread_conflict")
        self.select(key)
        return saved

    async def pending(self, record):
        # Pin the candidate before the first write or a replacement.
        # Until the journal commits, its previous state may also be absent.
        key = _fingerprint(record)
        if key != self._action.get("pending"):
            self._action.setdefault("expires_at", _now_ms() + approval_ttl_ms())
            self._action.update(next_pending=key, next_id=uuid.uuid4().hex)
            if "record" not in self._action:
                await self._save()
        self.check_deadline()
        if await _invoke(self._journal.pending, record) is not True:
            return False
        self.select(key)
        return True
