"""Project only documented wire types. Never infer an output from an observed reply."""

import collections
import csv
import json
import sys
from pathlib import Path


def canonical(x):
    if isinstance(x, list):
        return [canonical(v) for v in x]
    if isinstance(x, dict):
        return {k: canonical(v) for k, v in x.items()}
    if isinstance(x, float) and x.is_integer() and abs(x) < 2**53:
        return int(x)
    return x


def compact(x):
    return json.dumps(canonical(x), ensure_ascii=False, separators=(",", ":"))


def classify(node):
    branches = node["anyOf"]
    types = [b.get("type") for b in branches]
    if types == ["string", "object"] and "error" in branches[1].get("properties", {}):
        return "success/error"
    if "null" in types:
        return "nullable"
    if set(types) == {"object"}:
        tags = [
            {k: v["const"] for k, v in b["properties"].items() if "const" in v and k in b["required"]} for b in branches
        ]
        if any(len({t[k] for t in tags}) == len(tags) for k in set.intersection(*[set(t) for t in tags])):
            return "discriminated"
        return "object"
    if set(types) <= {"string", "number", "integer", "boolean"}:
        return "primitive"
    return "other"


def nodes(v):
    if isinstance(v, list):
        for item in v:
            yield from nodes(item)
    if isinstance(v, dict):
        if "anyOf" in v:
            yield classify(v)
        for item in v.values():
            yield from nodes(item)


def projections(schema):
    assert classify(schema) == "success/error"
    defs = schema.get("$defs", {})

    def literal(n, stack=()):
        if "$ref" in n:
            key = n["$ref"].split("/")[-1]
            if key in stack:
                raise ValueError("recursive")
            t = literal(defs[key], stack + (key,))
        elif "anyOf" in n:
            t = "(" + " | ".join(literal(b, stack) for b in n["anyOf"]) + ")"
        elif "contentSchema" in n:
            assert n["type"] == "string" and n["contentMediaType"] == "application/json"
            t = "string /* JSON */ & Encoded<" + literal(n["contentSchema"], stack) + ">"
        elif "const" in n:
            t = compact(n["const"])
        elif "enum" in n:
            t = " | ".join(map(compact, n["enum"]))
        elif "prefixItems" in n:
            t = "[" + ", ".join(literal(v, stack) for v in n["prefixItems"]) + "]"
        elif n.get("type") == "object":
            if "properties" in n:
                t = (
                    "{"
                    + ", ".join(
                        compact(k) + ("" if k in n.get("required", []) else "?") + ": " + literal(v, stack)
                        for k, v in n["properties"].items()
                    )
                    + "}"
                )
            elif "propertyNames" in n:
                t = (
                    "Partial<Record<"
                    + literal(n["propertyNames"], stack)
                    + ", "
                    + literal(n["additionalProperties"], stack)
                    + ">>"
                )
            else:
                t = "Record<string, " + literal(n["additionalProperties"], stack) + ">"
        elif n.get("type") == "array":
            t = "Array<" + literal(n.get("items", {}), stack) + ">"
        else:
            t = n.get("type", "unknown")
        if "default" in n:
            t += " /* default " + compact(n["default"]) + " */"
        if "format" in n:
            t += " /* " + n["format"] + " */"
        if "description" in n:
            t += " /* " + n["description"].replace("*/", "* /") + " */"
        return t

    def paths(n, p):
        if "contentSchema" in n:
            return [p + ": string containing JSON"] + paths(n["contentSchema"], p + ".JSON")
        if "properties" in n and "description" not in n:
            return [
                line
                for k, v in n["properties"].items()
                for line in paths(v, p + "." + compact(k) + ("" if k in n.get("required", []) else "?"))
            ]
        return [p + ": " + literal(n)]

    success, error = schema["anyOf"]
    a, b = paths(success, "$"), paths(error, "$")
    shared = [line for line in a if line in b]
    return dict(
        U1=compact(schema),
        U2="type Result = " + literal(success) + " | " + literal(error),
        U3="success\n" + "\n".join(a) + "\nerror\n" + "\n".join(b),
        U4="common\n"
        + "\n".join(shared)
        + "\nsuccess\n"
        + "\n".join(x for x in a if x not in shared)
        + "\nerror\n"
        + "\n".join(x for x in b if x not in shared),
        U5=literal(success),
    )


def inventory(path):
    import tiktoken

    enc = tiktoken.get_encoding("o200k_base")
    catalog = json.loads(path.read_text())
    with open("results/unions.csv", "w", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        labels = ["success/error", "discriminated", "nullable", "primitive", "object", "other"]
        writer.writerow(["cell", "tool", *labels, "defaults", "U1", "U2", "U3", "U4", "U5"])
        for cell, tools in catalog.items():
            for name, d in tools.items():
                schema = d["schema"]
                counts = collections.Counter(nodes(schema))
                values = projections(schema)
                writer.writerow(
                    [
                        cell,
                        name,
                        *[counts[k] for k in labels],
                        compact(schema).count('"default":'),
                        *[len(enc.encode_ordinary(v)) for v in values.values()],
                    ]
                )


if __name__ == "__main__":
    inventory(Path(sys.argv[1]))
