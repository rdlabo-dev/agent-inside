import json
from dataclasses import fields, is_dataclass
from decimal import Decimal
from enum import Enum
from functools import lru_cache
from math import isfinite
from typing import Annotated

import annotated_types as at
from pydantic import BaseModel, RootModel, TypeAdapter


@lru_cache
def _number_checks(model):
    # A model may have changed after construction. Recheck declared numeric
    # bounds on the current values without running input transformations again.
    checks = {}
    for name, field in model.model_fields.items():
        if field.annotation in (int, float, Decimal, int | None, float | None, Decimal | None):
            limits = [
                m for m in field.metadata if isinstance(m, (at.Gt, at.Ge, at.Lt, at.Le, at.Interval, at.MultipleOf))
            ]
            if limits:
                checks[name] = TypeAdapter(Annotated[field.annotation, *limits])
    return checks


def _check_values(value, *, raw=False, output=False, source=None):
    # A default or a validator can introduce a non-finite number even for valid JSON.
    if (isinstance(value, float) and not isfinite(value)) or (isinstance(value, Decimal) and not value.is_finite()):
        raise ValueError("Expected a finite number")
    # Enum and Literal lookup use Python equality, where True == 1 and False == 0.
    if isinstance(source, (int, float)):
        scalar = value.value if isinstance(value, Enum) else value
        if isinstance(scalar, (int, float, Decimal)) and isinstance(source, bool) != isinstance(scalar, bool):
            raise ValueError("Expected the declared boolean or numeric type")
    if isinstance(value, BaseModel):
        if output and "revalidate_instances" not in type(value).model_config:
            for name, check in _number_checks(type(value)).items():
                check.validate_python(getattr(value, name), strict=True)
        if isinstance(value, RootModel):
            source = {"root": source}
        elif isinstance(source, dict):
            original = {}
            for name, field in type(value).model_fields.items():
                # A scalar field can have an explicit conversion to an enum.
                if field.annotation in (bool, int, float):
                    continue
                key = field.validation_alias
                original[name] = source.get(key) if isinstance(key, str) and key in source else source.get(name)
            source = original
        _check_values(vars(value), output=output, source=source)
        _check_values(value.model_extra, output=output)
    elif is_dataclass(value) and not isinstance(value, type):
        for field in fields(value):
            item = source.get(field.name) if isinstance(source, dict) else None
            _check_values(getattr(value, field.name), output=output, source=item)
    elif isinstance(value, dict):
        for key, item in value.items():
            if raw and not isinstance(key, str):
                raise ValueError("Expected JSON input with string keys")
            _check_values(key, output=output)
            original = source.get(key) if isinstance(source, dict) else None
            _check_values(item, raw=raw, output=output, source=original)
    elif isinstance(value, (list, tuple, set, frozenset)):
        for index, item in enumerate(value):
            original = source[index] if isinstance(source, list) and index < len(source) else None
            _check_values(item, raw=raw, output=output, source=original)


def validate_arguments(inputs, args, *, direct=False):
    if direct:
        # Python callers can explicitly opt into field conversions.
        parsed = inputs.model_validate(args)
    else:
        # Strict JSON validation applies to nested models and accepts dates, enums and tuples.
        # Parsing fresh isolates the original proposal from mutating validators.
        try:
            _check_values(args, raw=True)
            raw = json.dumps(args, allow_nan=False)
        except (TypeError, RecursionError) as exc:
            raise ValueError("Expected JSON input") from exc
        parsed = inputs.model_validate_json(raw, strict=True)
    _check_values(parsed, source=None if direct else args)
    return parsed


def dump_result(adapter, value, *, by_alias=None):
    from ._turn import Turn

    _check_values(value, output=True)
    # A Python dictionary would already have lost colliding serialized keys.
    text = adapter.dump_json(value, by_alias=by_alias).decode()
    if not Turn.valid_model_json(text):
        raise ValueError("Expected unambiguous JSON output")
    return text
