"""Rebuild localized schemas from pinned tool contracts without task answers."""

import json
from pathlib import Path

import run
from pilot import plan as build_plan
from pydantic import create_model
from tau2.domains.telecom.data_model import Bill, Customer, Device, Line, Plan
from tau2.environment.regional import _regional_schema_model
from tau2.multilingual.runtime import language_environment_kwargs, pin_language_artifacts
from tau2.runner.build import build_environment

run.registry.register_agent_factory(run.Harness, "next")
out = Path("dist/notation-633")
out.mkdir(exist_ok=True, parents=True)
plan = build_plan(out / "selection", False)


def obj(**props):
    return dict(type="object", properties=props, required=list(props))


def schema(t, region):
    name = t.name
    raw = t.returns.model_json_schema()
    s = raw["properties"]["returns"]
    source = "Tool.returns"
    if "$defs" in raw:
        s["$defs"] = raw["$defs"]
    string = {"type": "string"}
    if name == "get_details_by_id":
        model = create_model("Result", result=(Customer | Line | Device | Bill | Plan, ...))
        if region:
            model = _regional_schema_model(model, region)
        union = model.model_json_schema()
        s = dict(union["properties"]["result"], **{"$defs": union["$defs"]})
        source = "return branches: Customer|Line|Device|Bill|Plan"
    if name in ["suspend_line", "resume_line"]:
        model = _regional_schema_model(Line, region) if region else Line
        line = model.model_json_schema()
        defs = line.pop("$defs", {})
        s = obj(message=string, line=line)
        if defs:
            s["$defs"] = defs
        source = "return dict + Line"
    if name == "get_data_usage":
        s = obj(
            line_id=string,
            data_used_gb=string,
            data_limit_gb=string,
            data_refueling_gb=string,
            cycle_end_date=dict(type="string", format="date"),
        )
        source = "return dict: numeric scalars serialized to strings, ISO date"
    if name == "refuel_data":
        s = obj(message=string, new_data_refueling_gb=string, charge=string)
        source = "return dict: numeric scalars serialized to strings"
    if name == "enable_roaming":
        s = string.copy()
        source = "both return branches str override Dict"
    if name == "list_all_product_types":
        s = dict(type="object", additionalProperties=string)
        source = "json.dumps product name to ID map"
    if name == "list_all_airports":
        s.pop("description", None)
        source = "AirportInfo list; contradictory dictionary doc omitted"
    s.pop("title", None)
    defs = s.pop("$defs", None)
    success = (
        s if s.get("type") == "string" else dict(type="string", contentMediaType="application/json", contentSchema=s)
    )
    wire = dict(anyOf=[success, obj(error=string)])
    if defs:
        wire["$defs"] = defs

    def untitled(v):
        if isinstance(v, dict):
            if isinstance(v.get("title"), str):
                del v["title"]
            for child in v.values():
                untitled(child)
        elif isinstance(v, list):
            for child in v:
                untitled(child)

    untitled(wire)
    # Inline singly referenced definitions where no sibling would be overwritten.
    for key in list(wire.get("$defs", {})):
        ref = "#/$defs/" + key

        def locations(node):
            if isinstance(node, dict):
                if node.get("$ref") == ref:
                    yield node
                for child in node.values():
                    yield from locations(child)
            elif isinstance(node, list):
                for child in node:
                    yield from locations(child)

        uses = list(locations(wire))
        if len(uses) != 1:
            continue
        item = uses[0]
        target = wire["$defs"][key]
        if set(item) & set(target) - {"description"}:
            continue
        if "description" in item and "description" in target:
            item["description"] += " " + target.pop("description")
        del item["$ref"]
        item.update(wire["$defs"].pop(key))
    if wire.get("$defs") == {}:
        del wire["$defs"]
    return wire, source


catalog = {}
for c in plan.configs:
    cell = f"{c.language}-{c.domain}"
    kw = language_environment_kwargs(pin_language_artifacts(c, update=False))
    env = build_environment(c.domain, env_kwargs=kw)
    catalog[cell] = {}
    for tool in env.get_tools():
        value, source = schema(tool, kw.get("regional_settings"))
        catalog[cell][tool.name] = dict(schema=value, source=source, official=tool.openai_schema["function"])
(out / "source.json").write_text(json.dumps(catalog, ensure_ascii=False))
