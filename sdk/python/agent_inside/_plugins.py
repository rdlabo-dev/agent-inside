import json
from collections.abc import Sequence
from inspect import iscoroutine

from ._types import ReadMeasurement

_MISSING = object()


def bind_plugins(plugins):
    from ._turn import Turn

    if not isinstance(plugins, Sequence) or isinstance(plugins, (str, bytes, bytearray)):
        raise TypeError("Expected a sequence of read facts plugins")
    if not plugins:
        return ()
    try:
        bound = tuple(
            (plugin.id, plugin.provide_read_facts, getattr(plugin, "matches_field", _MISSING)) for plugin in plugins
        )
    except Exception as error:
        raise TypeError("Expected plugins with id and provide_read_facts") from error
    remaining = Turn.body_limit()
    for name, provide, match in bound:
        if match is not _MISSING and not callable(match):
            raise TypeError("Expected a callable matches_field")
        if type(name) is not str or len(name) >= remaining or not callable(provide):
            raise TypeError("Expected a plugin id and callable provide_read_facts")
        remaining -= len(name) + 1
    if not Turn.valid_read_plugins(json.dumps([name for name, _, _ in bound], separators=(",", ":"))):
        raise TypeError("Expected unique versioned plugin IDs")
    return bound


def read_facts(plugins, turn, fields, question, has_access):
    question = str.__str__(question)
    selections = []
    for _, _, match in plugins:
        if match is _MISSING:
            selections.append(None)
            continue
        matches = []
        for field, description in fields:
            if not has_access():
                raise PermissionError("Access denied")
            try:
                result = match(question, field, description)
                if iscoroutine(result):
                    result.close()
                if type(result) is not bool:
                    return None
            except Exception:
                return None
            matches.append(result)
        selections.append(matches)
    measurement = turn.read_measurement(json.dumps(selections, separators=(",", ":")))
    if not measurement:
        return None
    data = json.loads(measurement)
    replies = []
    limit = turn.text_limit()
    remaining = turn.body_limit()
    for index in data["plugins"]:
        name, provide, match = plugins[index]
        if not has_access():
            raise PermissionError("Access denied")
        reading = ReadMeasurement(question, data["field"], data["description"], tuple(data["values"]))
        try:
            facts = provide(reading)
            if iscoroutine(facts):
                facts.close()
                return None
        except Exception:
            return None
        if facts is None:
            continue
        if type(facts) is not tuple or len(facts) != len(reading.values):
            return None
        # Bound allocation before serializing. The runtime checks the actual facts and resolves conflicts.
        for fact in facts:
            if type(fact) is not str or len(fact) > limit:
                return None
            try:
                remaining -= len(fact.encode())
            except UnicodeEncodeError:
                return None
            if remaining < 0:
                return None
        replies.append((name, facts, match is not _MISSING))
    if not replies:
        return None
    results = turn.read_facts(json.dumps([data["column"], replies], ensure_ascii=False, separators=(",", ":")))
    return json.loads(results) if results is not None else None
