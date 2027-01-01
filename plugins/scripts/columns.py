"""Shared installed-package checks for the calculations moved out of the SDK."""

import json


def _record(case, fixture, field, description, slot, value):
    shape = case.get("shape")
    mixed = case.get("mixed")
    cost = {"type": "integer", "description": fixture["costDescription"]}
    if mixed == "price" and not slot:
        return "price", {"type": "object", "properties": {"cost": cost}}, {"cost": value}
    column = {"type": "number"}
    if case.get("nullable") or any(None in batch for batch in case["reads"]):
        column = {"anyOf": [column, {"type": "null"}]}
    if not case.get("undescribed"):
        column["description"] = description
    fields = {field: column}
    result = {field: value}
    if shape:
        fields.update(label={"type": "string"}, cost=cost)
        result.update(fixture["box"])
    schema = {"type": "object", "properties": fields}
    if shape in ("array", "items"):
        if "itemSchema" in case:
            cost["description"] = description
            schema.update(case["itemSchema"])
        schema = {"type": "array", "items": schema}
        result = [fixture["box"] if n is None else {**fixture["box"], field: n} for n in value]
        if shape == "items":
            count = {"type": "integer", "description": fixture["boxCountDescription"]}
            schema = {"type": "object", "properties": {"items": schema, "count": count}}
            result = {"items": result, "count": len(result)}
    return "another" if mixed is True and slot else "measure", schema, result


def _notes(plugin, field, description, facts):
    if not facts:
        return None
    notes = []
    for index, fact in enumerate(facts):
        if fact is not None:
            detail = {"fact": fact} if isinstance(fact, str) else fact
            notes.append([index, {"calculation": dict(plugin=plugin, field=field, description=description, **detail)}])
    return notes or None


def _decimals(shape, reads, snapshot):
    """Expose the numbers the probe received, including when the actual calculator declines."""
    numbers = iter(snapshot)
    facts = []
    for tool, _, value in reads:
        if tool == "price":
            facts.append(None)
        elif shape == "items":
            facts.append({"array": "items", "facts": [next(numbers) for _ in value["items"]]})
        elif shape == "array":
            facts.append({"facts": [next(numbers) for _ in value]})
        else:
            facts.append(next(numbers))
    assert not list(numbers)
    return facts


def _readings(ids, fixture):
    for index, case in enumerate(fixture["cases"] + fixture["selection"]):
        # The installed SDK tests exercise aborted turns, schema refresh failure
        # and partial batches. These never give the plugin a reading.
        if any(key in case for key in ("tokenBudget", "schemaError", "executed")):
            continue
        field = case.get("field", "count")
        measure = fixture["measurements"][field]
        description = measure["description"]
        plugin = "zero-probe" if field == "count" else "unit-conversion"
        reads = []
        for step, (batch, facts) in enumerate(zip(case["reads"], case["facts"], strict=True)):
            for value in batch:
                reads.append(_record(case, fixture, field, description, len(reads), value))
            key = f"{field} case {index} generation {step + 1}"
            if plugin in ids:
                if case.get("resumed"):
                    # A saved lookup may be visible to the model, but has no fresh read index.
                    assert facts[0] is None
                    facts = facts[1:]
                wanted = _notes(plugin, field, description, facts)
                yield key, plugin, measure["question"], list(reads), wanted
            if "zero-probe" in ids:
                snapshots = case["snapshots"]
                digits = _decimals(case.get("shape"), reads, snapshots[step]) if step < len(snapshots) else None
                wanted = _notes("zero-probe", field, description, digits)
                yield key + " decimals", "zero-probe", f"Show decimals for {description}", list(reads), wanted


def _schemas():
    """Unsupported sibling declarations must never hide a competing column."""
    description = "Price in cents"
    integer = {"type": "integer", "description": description}
    cents = {"type": "object", "properties": {"cost": integer}}
    wanted = _notes("zero-probe", "cost", description, ["20"])
    yield "cents", cents, {"cost": 20}, wanted
    for value in ["20", "01", 1.25, 9007199254740992, True]:
        yield f"invalid integer {value!r}", cents, {"cost": value}, None
    yield "wider result", cents, {"cost": 20, "invoice": 4}, None
    yield "missing value", cents, {"total": 20}, None
    for alternative in [
        {"type": ["string", "number"]},
        {"$ref": "#/properties/cost", "type": "number"},
        {"oneOf": [{"type": "integer"}], "allOf": [{"type": "number"}]},
        {"anyOf": [{"type": "null"}, {"oneOf": [{"type": "number"}, {"type": "string"}]}]},
    ]:
        fields = {"cost": integer, "estimate": dict(alternative, description=description)}
        yield str(alternative), {"type": "object", "properties": fields}, {"cost": 20, "estimate": 21}, None

    # An escaped JSON pointer must dereference the named schema, not a
    # neighbouring path whose name only looks similar after unescaping.
    escaped = {"$ref": "#/$defs/price~1~0amount"}
    schema = {"type": "object", "$defs": {"price/~amount": integer}, "properties": {"cost": escaped}}
    yield "escaped slash and tilde", schema, {"cost": 20}, wanted
    yield "unresolved reference", dict(schema, **{"$defs": {"price": {"~amount": integer}}}), {"cost": 20}, None

    # A pointer into an array uses a canonical index in both bindings.
    for index, expected in [("0", wanted), ("00", None)]:
        prices = {"anyOf": [integer, {"type": "null"}]}
        pointer = {"$ref": "#/$defs/prices/anyOf/" + index}
        schema = {"type": "object", "$defs": {"prices": prices}, "properties": {"cost": pointer}}
        yield "array index " + index, schema, {"cost": 20}, expected

    ref = {"$ref": "#/$defs/amount"}
    nullable = {"anyOf": [{"type": "integer"}, {"type": "null"}]}
    for name, column, definition in [
        (
            "annotation on branch",
            {"anyOf": [dict(ref, description=description), {"type": "null"}]},
            {"type": "integer"},
        ),
        ("annotation on nullable", ref, dict(nullable, description=description)),
        ("null first", {"anyOf": [{"type": "null"}, ref]}, integer),
        ("nearest annotation", dict(ref, description=description), dict(nullable, description="Price in dollars")),
    ]:
        schema = {"type": "object", "$defs": {"amount": definition}, "properties": {"cost": column}}
        yield name, schema, {"cost": 20}, wanted
        other = dict(schema, properties={"cost": column, "estimate": integer})
        yield name + " competing", other, {"cost": 20, "estimate": 21}, None
        yield name + " competing null", other, {"cost": None, "estimate": 21}, None


def columns(ids, source):
    result = list(_readings(ids, json.loads(source.read_text())))
    if "zero-probe" in ids:
        for name, schema, value, wanted in _schemas():
            result.append((name, "zero-probe", "Show decimals for Price in cents", [("price", schema, value)], wanted))
    return result


def siblings(ids, source):
    """Give both SDKs the same public readings and expected final model input."""
    fixture = json.loads(source.read_text())
    for plugin, question, field, description, value, fact in fixture["lookups"]:
        if plugin not in ids:
            continue
        first = {field: value}
        note = dict(calculation=dict(plugin=plugin, field=field, description=description, fact=fact))
        annotated = "\n".join(json.dumps(obj, separators=(",", ":"), sort_keys=True) for obj in [first, note])
        for kind, include in fixture["siblings"]:
            second = {"status": "ready"} if kind == "unrelated" else {field: 1550}
            expected = [annotated if include else first, second]
            yield plugin, question, field, description, kind, [first, second], expected
