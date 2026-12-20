"""Adapt the shared Rust WASM exports to the SDK's native calling convention."""

import turn_wasm as wasm

chat_previews = wasm.chat_previews
page_contract = wasm.page_contract
page_result = wasm.page_result
approval_ttl_ms = wasm.approval_ttl_ms
can_expire = wasm.can_expire
resume_decision = wasm.resume_decision


def accepts_arguments(schema, arguments, *, output=False):
    return wasm.accepts_arguments(schema, arguments, output)


class Turn:
    temporary = staticmethod(wasm.Turn.temporary)

    @staticmethod
    def configured(limits, catalog):
        turn = wasm.Turn.configured(limits, catalog)
        turn.can_classify = turn.canClassify
        return turn

    @staticmethod
    def failure_reason(data):
        return wasm.Turn.failure_reason(data)

    @staticmethod
    def public_preview(data):
        value = wasm.Turn.public_preview(data)
        if not value:
            raise ValueError("invalid preview")
        return value
