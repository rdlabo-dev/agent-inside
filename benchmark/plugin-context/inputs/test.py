import asyncio
import json
import uuid
from copy import deepcopy
from importlib.metadata import version
from pathlib import Path
from types import SimpleNamespace

from agent_inside import Agent, AgentError, AgentHooks, AgentPlugin, memory_storage
from apps import Session, counter, request_stock, shop, stock
from controls import advise_only, ask_on_limit, hide_retry, preprocess, suggestion
from pydantic import ValidationError
from stock import stock as original

data = json.loads(Path(__file__).with_name("fixtures.json").read_text())
schemas = {}
first_inputs = {}
received = "在庫を確認しました。"
unsupported = "在庫は99箱です。"


async def replay(tool, key, storage, context):
    prior = None

    def generate(question, *, history, **options):
        nonlocal prior
        prior = [t["call"]["args"]["quantity"] for m in history for t in m.get("previousReads", [])]
        if not context.allowed:
            assert not prior and str(data["stockCount"]) not in str(history)
        return {"text": "確認済みです。"}

    agent = Agent(SimpleNamespace(generate=generate), tools=[tool])
    try:
        await agent.run("直前に何を調べましたか？", storage=storage, thread_id=key, context=context)
    except AgentError as error:
        if context.allowed or error.reason != "thread_conflict":
            raise
        assert prior is None
        return error.reason
    return prior


async def run(f):
    path = f.get("path", "shared")
    tool = stock if path == "shared" else preprocess(data["selected"]) if path == "preprocess" else original
    application = counter if f.get("app") == "counter" else shop
    hosted = path in ("shared", "guarded", "once")
    schema_key = path if path in ("shared", "preprocess") else "original"
    final_text = unsupported if f.get("model") else received
    expected = (
        {"quantity": data["selected"]["quantity"], "count": data["stockCount"]}
        if path == "shared"
        else data["stockCount"]
    )
    storage = memory_storage()
    key = str(uuid.uuid4())
    calls, prompts, hooks, clicks = [], [], [], []
    checked = 0
    manual = False

    def accepts(value, expected):
        nonlocal checked
        checked += 1
        if f.get("revoke") == "policy":
            context.allowed = False
        return application(value, expected)

    def count(order):
        assert context.allowed and order == data["selected"] and type(order["quantity"]) is int, f["id"]
        (clicks if manual else calls).append(order["quantity"])
        if f.get("revoke") == "service":
            context.allowed = False
        return f.get("stockCount", data["stockCount"])

    context = Session(
        f.get("revoke") != "before", count, None if f.get("noChoice") else deepcopy(data["selected"]), accepts
    )

    def before_generate(ctx):
        for definition in ctx.tools:
            if definition.name == "stock":
                schemas[schema_key] = definition.input_schema["properties"]["quantity"]
        hooks.extend(r.args["quantity"] for r in ctx.get_reads())

    plugins = [AgentPlugin(id="record-inputs", hooks=AgentHooks(before_generate=before_generate))]
    if path in ("hint", "hide"):
        plugins.append(advise_only(path == "hide"))
    if path == "guarded":
        plugins.append(hide_retry)

    def generate(question, *, tools, system, history, **options):
        assert len(prompts) < 3, f["id"]
        offered = "stock" in tools
        hinted = suggestion in question
        if offered:
            assert tools["stock"]["inputSchema"]["properties"]["quantity"] == schemas[schema_key], f["id"]
        if not prompts:
            first_inputs[f["id"]] = deepcopy((question, system, history, tools))
        assert offered == (
            path != "hide"
            and f.get("revoke") != "before"
            and not ((f.get("model") == "insist" or path == "once") and len(prompts) > 0)
        ), f["id"]
        assert hinted == (path in ("hint", "hide")), f["id"]
        replayed = [p["call"]["args"]["quantity"] for p in history]
        diagnostic = "Wrong type: quantity" in system
        prompts.append({"offered": offered, "hinted": hinted, "replayed": replayed, "diagnostic": diagnostic})
        if f.get("revoke") == "model":
            context.allowed = False
        if f.get("model") == "skip":
            return {"text": final_text}
        if len(prompts) == 1:
            return {
                "calls": [{"name": "stock", "args": deepcopy(args)} for args in f.get("proposals", [data["submitted"]])]
            }
        if len(prompts) == 2 and "retryWith" in f:
            return {"calls": [{"name": "stock", "args": deepcopy(f["retryWith"])}]}
        return {"text": final_text}

    limits = {"max_steps": f["maxSteps"]} if "maxSteps" in f else None

    async def invoke(proof=None):
        agent = Agent(
            SimpleNamespace(generate=generate),
            tools=[tool],
            plugins=plugins + [proof] if proof else plugins,
            limits=limits,
        )
        result = await agent.run(data["question"], context=context, storage=storage, new_thread_id=key)
        assert result.status == "completed" and result.usage.requests == len(prompts)
        assert result.output == final_text
        if f.get("revoke") == "view":
            context.allowed = False

    view = None
    try:
        if hosted:
            view = await request_stock(
                context, (lambda proof: ask_on_limit(lambda: invoke(proof))) if path == "once" else invoke
            )
            outcome = view["kind"]
            if outcome == "ask":
                assert view == {"kind": "ask", "question": "商品・単位・数量を確認してください。"}
            if outcome == "locked":
                assert view == {"kind": "locked"}
            if outcome == "answer":
                assert view == {"kind": "answer", "stock": expected}
        else:
            await invoke()
            outcome = "unverified" if path == "hide" else "answer"
    except AgentError as error:
        if error.reason != "max_steps":
            raise
        outcome = error.reason
    except PermissionError as error:
        assert str(error) == "Access denied"
        outcome = "denied"
    except ValidationError:
        if f.get("stockCount", 0) >= 0:
            raise
        outcome = "invalid-output"

    assert outcome == f["outcome"] and len(prompts) == f["requests"] and calls == f["reads"], (
        f["id"],
        outcome,
        prompts,
        calls,
    )
    saved = await storage.load(key)
    records = saved["messages"][-1].get("tools", []) if saved else []
    assert bool(saved) == f.get("stored", outcome in ("answer", "unverified")), f["id"]
    if saved:
        assert saved["messages"][-1]["content"] == final_text, f["id"]
    assert [r["input"]["quantity"] for r in records] == f["saved"], f["id"]
    for record in records:
        assert record["tool_id"] == tool.id, f["id"]
        assert record["input"] == {**data["selected"], "quantity": record["input"]["quantity"]}, f["id"]
        assert record["output"] == expected, f["id"]
    sent = [n for p in prompts for n in p["replayed"]]
    assert sent == ([data["submitted"]["quantity"]] if path == "preprocess" else f["saved"]), f["id"]
    assert hooks == f["saved"], f["id"]
    assert sum(p["diagnostic"] for p in prompts) == f.get("quantityDiagnostics", 0), f["id"]
    if f.get("revoke") == "policy":
        assert checked == 1
    row = {
        "id": f["id"],
        "outcome": outcome,
        "visible": view,
        "storedText": saved["messages"][-1]["content"] if saved else None,
        "requests": len(prompts),
        "policyChecks": checked,
        "inventory": calls,
        "modelInputs": sent,
        "pluginInputs": hooks,
        "stored": bool(saved),
        "saved": [r["input"]["quantity"] for r in records],
        "savedOutputs": [r["output"] for r in records],
        "offeredByRequest": [p["offered"] for p in prompts],
        "quantityDiagnostics": sum(p["diagnostic"] for p in prompts),
    }
    if f.get("followup"):
        row["next"] = await replay(tool, key, storage, context)
        context.allowed = False
        row["revoked"] = await replay(tool, key, storage, context)
        assert row["next"] == f["saved"] and row["revoked"] == "thread_conflict" and calls == f["reads"], f["id"]
    if f.get("click"):
        assert outcome == "ask" and saved is None
        manual = True
        context.allowed = f["click"] == "read"
        selected = deepcopy(data["selected"])
        if context.allowed:
            assert original(**selected, context=context) == data["stockCount"]
        else:
            try:
                original(**selected, context=context)
            except PermissionError as error:
                assert str(error) == "Access denied"
            else:
                raise AssertionError("Revoked access reached a direct read")
        assert clicks == ([selected["quantity"]] if context.allowed else [])
        row["afterClick"] = clicks
        assert await storage.load(key) is None
    return row


async def main():
    rows = [await run(f) for f in data["cases"]]
    assert first_inputs["shop"] == first_inputs["counter"]
    assert first_inputs["original-strict"] == first_inputs["original-guarded"]
    assert first_inputs["original-strict"] == first_inputs["original-once"]
    assert first_inputs["shop"][-1] != first_inputs["original-strict"][-1]
    print(json.dumps({"version": version("agent-inside"), "schemas": schemas, "rows": rows}))


asyncio.run(main())
