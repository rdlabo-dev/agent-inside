import json
from collections.abc import Sequence
from inspect import iscoroutine

from ._types import ReadMeasurement


def bind_plugins(plugins):
    from ._turn import Turn

    if not isinstance(plugins, Sequence) or isinstance(plugins, (str, bytes, bytearray)):
        raise TypeError("Expected a sequence of read facts plugins")
    if not plugins:
        return ()
    try:
        bound = tuple((plugin.id, plugin.matches_field, plugin.provide_read_facts) for plugin in plugins)
    except Exception as error:
        raise TypeError("Expected plugins with id, matches_field and provide_read_facts") from error
    remaining = Turn.body_limit()
    for name, match, provide in bound:
        if type(name) is not str or len(name) >= remaining or not callable(match) or not callable(provide):
            raise TypeError("Expected a plugin ID and callable matches_field and provide_read_facts")
        remaining -= len(name) + 1
    if not Turn.valid_read_plugins(json.dumps([name for name, _, _ in bound], separators=(",", ":"))):
        raise TypeError("Invalid or duplicate read plugin ID")
    return bound


def _call(has_access, callback, *args):
    if not has_access():
        raise PermissionError("Access denied")
    try:
        result = callback(*args)
        if iscoroutine(result):
            result.close()
            return None
        return result
    except Exception:
        return None


def read_facts(plugins, turn, fields, question, has_access):
    question = str.__str__(question)
    selections = []
    for _, match, _ in plugins:
        matches = []
        for field, description in fields:
            result = _call(has_access, match, question, field, description)
            if type(result) is not bool:
                # Discard earlier matches but preserve the plugin's index.
                matches = [False] * len(fields)
                break
            matches.append(result)
        selections.append(matches)
    measurement = turn.read_measurement(json.dumps(selections, separators=(",", ":")))
    if not measurement:
        return None
    data = json.loads(measurement)
    replies = []
    limit = turn.text_limit()
    remaining = body_limit = turn.body_limit()
    for index in data["plugins"]:
        name, _, provide = plugins[index]
        reading = ReadMeasurement(question, data["field"], data["description"], tuple(data["values"]))
        facts = _call(has_access, provide, reading)
        if type(facts) is not tuple or len(facts) != len(reading.values):
            continue
        # Bound allocation before serializing. Invalid replies consume no other plugin's budget.
        size = 0
        for fact in facts:
            if type(fact) is not str or len(fact) > limit:
                break
            try:
                length = turn.read_fact_size(fact)
            except UnicodeEncodeError:
                break
            size += length
            if not length or size > body_limit:
                break
        else:
            remaining -= size
            if remaining < 0:
                return None
            replies.append((name, facts))
    if not replies:
        return None
    results = turn.read_facts(json.dumps([data["column"], replies], ensure_ascii=False, separators=(",", ":")))
    return json.loads(results) if results is not None else None
