import json
from decimal import Decimal
from math import isfinite

from pydantic import BaseModel


def _check_values(value, *, raw=False):
    # A default or a validator can introduce a non-finite number even for valid JSON.
    if (isinstance(value, float) and not isfinite(value)) or (isinstance(value, Decimal) and not value.is_finite()):
        raise ValueError("Expected a finite number")
    if isinstance(value, BaseModel):
        _check_values(vars(value))
        _check_values(value.model_extra)
    elif isinstance(value, dict):
        for key, item in value.items():
            if raw and not isinstance(key, str):
                raise ValueError("Expected JSON input with string keys")
            _check_values(key)
            _check_values(item, raw=raw)
    elif isinstance(value, (list, tuple, set, frozenset)):
        for item in value:
            _check_values(item, raw=raw)


def validate_arguments(inputs, args):
    # JSON strictness applies to nested models and still accepts dates, enums and tuples.
    # Parsing fresh also isolates the original proposal from mutating validators.
    try:
        _check_values(args, raw=True)
        raw = json.dumps(args, allow_nan=False)
    except (TypeError, RecursionError) as exc:
        raise ValueError("Expected JSON input") from exc
    parsed = inputs.model_validate_json(raw, strict=True)
    _check_values(parsed)
    return parsed


def dump_result(adapter, value, *, by_alias=None):
    from ._turn import Turn

    _check_values(value)
    # A Python dictionary would already have lost colliding serialized keys.
    text = adapter.dump_json(value, by_alias=by_alias).decode()
    if not Turn.valid_model_json(text):
        raise ValueError("Expected unambiguous JSON output")
    return text
