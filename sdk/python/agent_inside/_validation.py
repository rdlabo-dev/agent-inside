import json
from dataclasses import fields, is_dataclass
from decimal import Decimal
from enum import Enum
from functools import lru_cache
from math import isfinite
from typing import Annotated

import annotated_types as at
from pydantic import BaseModel, TypeAdapter
from pydantic_core import SchemaValidator, core_schema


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


def _check_values(value, *, raw=False, output=False):
    # A default or a validator can introduce a non-finite number even for valid JSON.
    if (isinstance(value, float) and not isfinite(value)) or (isinstance(value, Decimal) and not value.is_finite()):
        raise ValueError("Expected a finite number")
    if isinstance(value, BaseModel):
        if output and "revalidate_instances" not in type(value).model_config:
            for name, check in _number_checks(type(value)).items():
                check.validate_python(getattr(value, name), strict=True)
        _check_values(vars(value), output=output)
        _check_values(value.model_extra, output=output)
    elif is_dataclass(value) and not isinstance(value, type):
        for field in fields(value):
            _check_values(getattr(value, field.name), output=output)
    elif isinstance(value, dict):
        for key, item in value.items():
            if raw and not isinstance(key, str):
                raise ValueError("Expected JSON input with string keys")
            _check_values(key, output=output)
            _check_values(item, raw=raw, output=output)
    elif isinstance(value, (list, tuple, set, frozenset)):
        for item in value:
            _check_values(item, raw=raw, output=output)


def _distinct_value(raw, validate):
    value = validate(raw)
    scalar = value.value if isinstance(value, Enum) else value
    if isinstance(raw, (int, float)) and isinstance(scalar, (int, float, Decimal)):
        if isinstance(raw, bool) != isinstance(scalar, bool):
            raise ValueError("Expected the declared boolean or numeric type")
    return value


def _distinct_keys(raw, validate):
    # A wrap validator receives Python objects. Re-enter JSON mode so a
    # declared integer key still accepts a JSON property such as "1".
    value = validate(json.dumps(raw, allow_nan=False))
    if isinstance(raw, dict) and len(raw) != len(value):
        raise ValueError("Dictionary keys must stay distinct")
    return value


@lru_cache
def _json_validator(inputs):
    # Check values at the conversion itself. After a set or dictionary is
    # built, Python may already have combined True with 1 or "01" with "1".
    changed = False

    def protect(node):
        nonlocal changed
        if isinstance(node, list):
            return [protect(item) for item in node]
        if isinstance(node, tuple):
            return tuple(protect(item) for item in node)
        if not isinstance(node, dict):
            return node
        kind = node.get("type")
        # Field names can themselves be "default", "metadata" or "type".
        if not isinstance(kind, str):
            return {name: protect(field) for name, field in node.items()}
        schema = {
            k: v if k in ("metadata", "serialization", "default", "config") else protect(v) for k, v in node.items()
        }
        if kind == "dict" and (schema.get("keys_schema") or {}).get("type") == "int":
            ref = schema.pop("ref", None)
            changed = True
            return core_schema.no_info_wrap_validator_function(_distinct_keys, core_schema.json_schema(schema), ref=ref)
        if kind == "enum":
            values = [member.value for member in schema["members"]]
        elif kind == "literal":
            values = schema["expected"]
        else:
            return schema
        if not any(isinstance(v, (int, float, Decimal)) for v in values):
            return schema
        changed = True
        return core_schema.no_info_wrap_validator_function(_distinct_value, schema, ref=schema.pop("ref", None))

    schema = protect(inputs.__pydantic_core_schema__)
    if not changed:
        return inputs.model_validate_json
    # Existing nested model validators do not contain the checks above.
    return SchemaValidator(schema, _use_prebuilt=False).validate_json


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
        parsed = _json_validator(inputs)(raw, strict=True)
    _check_values(parsed)
    return parsed


def dump_result(adapter, value, *, by_alias=None):
    from ._turn import Turn

    _check_values(value, output=True)
    # A Python dictionary would already have lost colliding serialized keys.
    text = adapter.dump_json(value, by_alias=by_alias).decode()
    if not Turn.valid_model_json(text):
        raise ValueError("Expected unambiguous JSON output")
    # A serializer or computed field can introduce infinity after validation.
    # Pydantic encodes it as null. Check the declared output without running it twice.
    if "null" in text:
        data = json.loads(text)
        if data is None or (isinstance(data, dict) and None in data.values()):
            if by_alias is None:
                by_alias = adapter.core_schema.get("config", {}).get("serialize_by_alias", False)
            schema = adapter.json_schema(mode="serialization", by_alias=by_alias)
            if data is None:
                missing = [schema]
            else:
                properties = schema.get("properties", {})
                missing = [properties.get(key, {}) for key, item in data.items() if item is None]
            if any(field.get("type") in ("number", "integer") for field in missing):
                raise ValueError("Expected a finite number")
    return text
