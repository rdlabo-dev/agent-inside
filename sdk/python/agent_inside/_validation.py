import json
from dataclasses import fields, is_dataclass
from decimal import Decimal
from enum import Enum
from functools import lru_cache
from inspect import signature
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


def _tag_key(key):
    # Keep each entry until we can detect keys made equal by validation.
    return object(), key


def _distinct_keys(entries):
    values = {key: item for (_, key), item in entries.items()}
    if len(entries) != len(values):
        raise ValueError("Dictionary keys must stay distinct")
    return values


def _nested_model(schema, definitions, by_name):
    # Pyodide's older Pydantic reuses the original validator for nested
    # models. Build this model as a root so its fields use our schema too.
    @lru_cache
    def build():
        inner = core_schema.definitions_schema(schema["schema"], definitions)
        return SchemaValidator({**schema, "schema": inner})

    def check(raw, info):
        if info.mode == "json":
            try:
                encoded = json.dumps(raw, allow_nan=False)
            except TypeError:
                # A validated default may already be a Python model or date.
                return build().validate_python(raw, strict=True)
            return build().validate_json(encoded, strict=True)
        if by_name:
            return build().validate_python(raw, by_name=True, by_alias=False)
        return build().validate_python(raw)

    return core_schema.with_info_plain_validator_function(check, ref=schema.get("ref"))


def _validator(source, original, by_name=False):
    # Check values at the conversion itself. After a set or dictionary is
    # built, Python may already have combined True with 1 or "01" with "1".
    changed = False
    can_rebuild = "_use_prebuilt" in signature(SchemaValidator).parameters
    definitions = []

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
            k: v if k in ("metadata", "serialization", "default", "config", "keys_schema") else protect(v)
            for k, v in node.items()
        }
        if kind == "definitions":
            # A shared alias can occur as a JSON key and as a value. Keep
            # the original definitions for keys, which Pydantic reads as strings.
            for item in schema["definitions"]:
                item["ref"] = "value:" + item["ref"]
            schema["definitions"].extend(node["definitions"])
            definitions.extend(schema["definitions"])
        elif kind == "definition-ref":
            schema["schema_ref"] = "value:" + schema["schema_ref"]
        if kind in ("model", "dataclass") and not can_rebuild and node is not source:
            return _nested_model(schema, definitions, by_name)
        if kind == "dict" and schema.get("keys_schema"):
            # Let Pydantic validate keys in their original mode. Wrapping the
            # whole dictionary before validation loses JSON key semantics.
            changed = True
            keys = schema["keys_schema"]
            # Direct Python calls can supply booleans even as keys.
            key = core_schema.json_or_python_schema(keys, protect(keys))
            schema["keys_schema"] = core_schema.no_info_after_validator_function(_tag_key, key)
            return core_schema.no_info_after_validator_function(_distinct_keys, schema, ref=schema.pop("ref", None))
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

    schema = protect(source)
    if not changed:
        return original
    # Existing nested model validators do not contain the checks above.
    # The Pydantic version bundled with Pyodide lacks this constructor option.
    if can_rebuild:
        return SchemaValidator(schema, _use_prebuilt=False)
    return SchemaValidator(schema)


@lru_cache
def _input_validator(inputs, by_name):
    return _validator(inputs.__pydantic_core_schema__, inputs.__pydantic_validator__, by_name)


def validate_output(adapter, raw):
    return _validator(adapter.core_schema, adapter.validator).validate_json(raw, strict=True)


def validate_arguments(inputs, args, *, direct=False, by_name=False):
    validator = _input_validator(inputs, by_name)
    if direct:
        # Python callers can explicitly opt into field conversions.
        if by_name:
            return validator.validate_python(args, by_name=True, by_alias=False)
        parsed = validator.validate_python(args)
    else:
        # Strict JSON validation applies to nested models and accepts dates, enums and tuples.
        # Parsing fresh isolates the original proposal from mutating validators.
        try:
            _check_values(args, raw=True)
            raw = json.dumps(args, allow_nan=False)
        except (TypeError, RecursionError) as exc:
            raise ValueError("Expected JSON input") from exc
        parsed = validator.validate_json(raw, strict=True)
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
