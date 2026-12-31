"""Read-only adapter for the same native Rust library as the Node experiment."""

import json


def same_json(left, right):
    """Native dict equality treats JSON booleans as integers, unlike the JS adapter."""
    if type(left) in (float, int) and type(right) in (float, int):
        return left == right
    if type(left) is not type(right):
        return False
    if type(left) is dict:
        return left.keys() == right.keys() and all(same_json(left[k], right[k]) for k in left)
    if type(left) is list:
        return len(left) == len(right) and all(same_json(a, b) for a, b in zip(left, right, strict=True))
    return left == right


def _apply(engine, ids, question, reads):
    if not isinstance(question, str) or not isinstance(reads, list) or not reads:
        return None
    name = reads[0]["name"]
    properties = reads[0]["properties"]
    if not isinstance(name, str) or not name or not isinstance(properties, dict) or len(properties) != 1:
        return None
    (field,) = properties
    if not isinstance(field, str):
        return None
    kind = properties[field]["type"]
    description = properties[field]["description"]
    if kind not in ("integer", "number") or not isinstance(description, str):
        return None
    tokens = []
    for read in reads:
        if read["name"] != name or not same_json(read["properties"], properties):
            return None
        row = read["value"]
        if not isinstance(row, dict) or len(row) != 1 or field not in row:
            return None
        value = row[field]
        if type(value) not in (int, float) or (kind == "integer" and not value.is_integer()):
            return None
        tokens.append(json.dumps(value, allow_nan=False))
    result = engine.evaluate(ids, question, field, description, tokens)
    if result:
        return [dict(plugin=result[0], field=field, fact=fact) for fact in result[1:]]
    return None


def install(plugins):
    if not isinstance(plugins, list) or not all(isinstance(item, str) for item in plugins):
        raise TypeError("Invalid plugins")
    ids = list(plugins)
    if not ids:
        return lambda batch: None
    from dist import _calculators as engine

    if not engine.registered(ids):
        raise TypeError("Unknown or duplicate calculator")

    def apply(batch):
        try:
            return _apply(engine, ids, batch["question"], batch["reads"])
        except (TypeError, KeyError, ValueError, OverflowError, IndexError, RuntimeError):
            return None

    return apply
