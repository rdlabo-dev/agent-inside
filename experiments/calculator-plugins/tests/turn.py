"""Scripted custom-model boundary for a single fresh, read-only SDK turn."""

import json
from copy import deepcopy
from inspect import isawaitable

from calculators import install, same_json


def encode(data):
    return json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def attach(question, options, proposals, calculate):
    if not proposals or len(options["history"]) != len(proposals) or "files" in options:
        return options
    try:
        reads = []
        for row, (name, args, offered) in zip(options["history"], proposals, strict=True):
            if not same_json(row["call"], dict(name=name, args=args)):
                return options
            definition = offered["outputSchema"]
            if definition.get("type") != "object" or not same_json(options["tools"][name]["outputSchema"], definition):
                return options
            reads.append(dict(name=name, properties=definition["properties"], value=row["result"]))
        notes = calculate(dict(question=question, reads=reads))
        if not notes or len(notes) != len(reads):
            return options
        view = dict(options, history=deepcopy(options["history"]))
        for entry, note in zip(view["history"], notes, strict=True):
            entry["result"] = encode(entry["result"]) + "\n" + encode(dict(calculation=note))
        return view if len(encode([[question], view]).encode()) <= 65536 else options
    except Exception:
        return options


class Turn:
    def __init__(self, model, calculate):
        self.model, self.calculate = model, calculate
        self.proposed = []
        self.disabled = False

    async def generate(self, question, **options):
        tools = deepcopy(options["tools"])
        view = options if self.disabled else attach(question, options, self.proposed, self.calculate)
        response = self.model.generate(question, **view)
        if isawaitable(response):
            response = await response
        try:
            data = response[0] if isinstance(response, tuple) else response
            for call in data.get("calls", []):
                name = call["name"]
                if "outputSchema" not in tools[name]:
                    self.disabled = True
                    break
                self.proposed.append((name, deepcopy(call["args"]), tools[name]))
        except (AttributeError, KeyError, TypeError, IndexError):
            self.disabled = True
        return response


def for_turn(model, ids):
    calculate = install(ids)
    return Turn(model, calculate) if ids else model
