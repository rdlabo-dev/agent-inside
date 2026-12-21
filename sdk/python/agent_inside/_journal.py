"""Persist recoverable tool activity within a stored turn."""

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


def _fingerprint(record):
    # Compare the exact offer across saves, including a separately stored journal.
    data = json.dumps(record, sort_keys=True, allow_nan=False, separators=(",", ":"))
    return hashlib.sha256(data.encode()).hexdigest()


def _matching_key(checkpoint, record):
    if record:
        key = _fingerprint({**record, "state": "pending"})
        if key in (checkpoint.get("pending"), checkpoint.get("next_pending")):
            return key
    return None


async def _retire_offer(journal, checkpoint, record, *, expired_only=False):
    if (
        not isinstance(record, dict)
        or record.get("operation") != checkpoint["run_id"]
        or not _matching_key(checkpoint, record)
    ):
        return False
    state = record.get("state")
    if expired_only:
        deadline = checkpoint.get("expires_at")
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

    def __init__(self, checkpoint, save):
        self._checkpoint = checkpoint
        self._save = save

    def load(self):
        return deepcopy(self._checkpoint.get("record"))

    async def _replace(self, expected, record):
        if self.load() != expected:
            return False
        self._checkpoint["record"] = deepcopy(record)
        await self._save()
        return True

    cancel = _replace

    async def pending(self, record):
        old = self.load()
        if old and old["state"] != "pending":
            return False
        return await self._replace(old, record)

    async def claim(self, record):
        if not await self._replace({**record, "state": "pending"}, record):
            return False
        return dict(claimed=record, authorized=True, valid=True, revision=record["previewResult"]["revision"])

    def preview(self, name, args):
        raise ValueError("Supply a tool preview or an application journal")

    def reconcile(self, call):
        return {"status": "unknown"}


class _RecoveryJournal:
    """Check the record actually consumed by the turn. Keep host writes atomic."""

    def __init__(self, journal, checkpoint, save, decision):
        self.restored_preview = None
        self._decision = decision
        self._journal = journal
        self._checkpoint = checkpoint
        self._save = save

    def __getattr__(self, name):
        return getattr(self._journal, name)

    def _select(self, key):
        # A decision belongs to this occurrence, even if an older quote returns.
        # Keep its ID stable only while the same pending record stays current.
        if self._checkpoint["pending"] != key:
            self._checkpoint.update(pending=key, interrupt_id=uuid.uuid4().hex)
        self._checkpoint.pop("next_pending", None)

    def _expired(self):
        deadline = self._checkpoint.get("expires_at")
        return type(deadline) is not int or _now_ms() >= deadline

    def check_deadline(self):
        if self._expired():
            raise _ThreadError("thread_conflict")

    def public_interrupt(self, record):
        self.check_deadline()
        preview = json.loads(Turn.public_preview(_wire(record["previewResult"])))
        return Interrupt(self._checkpoint["interrupt_id"], preview, self._checkpoint["expires_at"])

    async def claim(self, record):
        self.check_deadline()
        receipt = await _invoke(self._journal.claim, record)
        self.check_deadline()
        return receipt

    def approve(self, pending):
        # The scoped decision, loaded record and freshly recomputed preview
        # must agree. The host rechecks authority and expiry at atomic claim.
        if not self._decision or not self._decision[1] or _fingerprint(pending) != self._checkpoint["pending"]:
            return False
        return dict(approved=pending, authorized=True, valid=True, revision=pending["previewResult"]["revision"])

    async def load(self):
        saved = await _invoke(self._journal.load)
        if not self._checkpoint.get("pending") and (saved is None or not self._checkpoint.get("next_pending")):
            return saved
        key = _matching_key(self._checkpoint, saved)
        if key is None:
            raise _ThreadError("thread_conflict")
        if saved["state"] == "cancelled":
            # A cancellation left by automatic expiry is not a human decline.
            self.check_deadline()
        if saved["state"] == "pending" and not self._decision:
            self.check_deadline()
            # Recover the displayed quote. Only an explicit decision requests a fresh quote.
            self.restored_preview = deepcopy(saved["previewResult"])
        # An exact retry after dispatch can only enter Rust receipt reconciliation.
        if saved["state"] == "claimed" and self._decision and self._decision[1] and key == self._checkpoint["pending"]:
            return saved
        if self._decision:
            action = resume_decision(
                saved["state"], self._decision[1], key == self._checkpoint["pending"], self._expired(), False
            )
            if action == "expired":
                raise _ThreadError("thread_conflict")
            if action not in ("approve", "decline", "acknowledge"):
                raise _ThreadError("thread_conflict")
        self._select(key)
        return saved

    async def pending(self, record):
        # Pin the candidate before the first write or a replacement.
        # Until the journal commits, its previous state may also be absent.
        key = _fingerprint(record)
        if self.restored_preview is not None:
            self.check_deadline()
            return key == self._checkpoint["pending"]
        if key != self._checkpoint.get("pending"):
            self._checkpoint.setdefault("expires_at", _now_ms() + approval_ttl_ms())
            self._checkpoint["next_pending"] = key
            await self._save()
        self.check_deadline()
        if await _invoke(self._journal.pending, record) is not True:
            return False
        self._select(key)
        return True


class _ReadCheckpoint:
    """Persist projected results only after a whole batch succeeds."""

    def __init__(self, checkpoint, save):
        self._checkpoint = checkpoint
        self._save = save
        self._restored = checkpoint.get("facts", {}).copy()

    async def read(self, operations, call, context):
        key = _fingerprint(call)
        if "facts" in self._checkpoint and key in self._restored:
            await operations.require(call["name"], context)
            return deepcopy(self._restored[key])
        return deepcopy(await operations.read(call["name"], call["args"], context))

    async def record(self, calls, results):
        if "facts" not in self._checkpoint:
            self._restored.clear()
        facts = self._checkpoint.setdefault("facts", {})
        for call, result in zip(calls, results, strict=True):
            facts[_fingerprint(call)] = deepcopy(result)
        await self._save()
