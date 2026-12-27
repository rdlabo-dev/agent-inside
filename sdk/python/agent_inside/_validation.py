import json
from dataclasses import fields, is_dataclass
from decimal import Decimal
from enum import Enum
from functools import lru_cache
from math import isfinite
from typing import Annotated, get_args, get_type_hints

import annotated_types as at
from pydantic import AliasChoices, AliasPath, BaseModel, RootModel, TypeAdapter
from pydantic.fields import FieldInfo
from pydantic_core import PydanticUndefined
from typing_extensions import is_typeddict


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


def _field_input(source, name, alias):
    choices = alias.choices if isinstance(alias, AliasChoices) else (alias,)
    for key in choices:
        item = key.search_dict_for_path(source) if isinstance(key, AliasPath) else source.get(key, PydanticUndefined)
        if item is not PydanticUndefined:
            return item
    return source.get(name)


@lru_cache
def _record_fields(model):
    if issubclass(model, BaseModel):
        return model.model_fields
    hints = get_type_hints(model, include_extras=True)
    if is_dataclass(model):
        return {f.name: FieldInfo.from_annotated_attribute(hints[f.name], f) for f in fields(model)}
    return {name: FieldInfo.from_annotation(hint) for name, hint in hints.items()}


def _check_record(model, items, source, output):
    fields_by_name = _record_fields(model) if isinstance(source, dict) else {}
    config = getattr(model, "model_config", getattr(model, "__pydantic_config__", {}))
    for name, item in items:
        field = fields_by_name.get(name)
        original = annotation = None
        # A scalar field can have an explicit conversion to an enum.
        if field and field.annotation not in (bool, int, float):
            annotation = field.annotation
            alias = field.validation_alias if config.get("validate_by_alias", True) else None
            original = source.get(name) if alias is None else _field_input(source, name, alias)
        _check_values(item, output=output, source=original, annotation=annotation)


def _number_keys(items):
    keys = set()
    for item in items:
        scalar = item.value if isinstance(item, Enum) else item
        if isinstance(scalar, (int, float, Decimal)) and scalar in (0, 1):
            keys.add((scalar, isinstance(scalar, bool)))
    return keys


def _check_values(value, *, raw=False, output=False, source=None, annotation=None):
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
        _check_record(type(value), vars(value).items(), source, output)
        _check_values(value.model_extra, output=output)
    elif is_dataclass(value) and not isinstance(value, type):
        items = ((f.name, getattr(value, f.name)) for f in fields(value))
        _check_record(type(value), items, source, output)
    elif isinstance(value, dict) and is_typeddict(annotation):
        _check_record(annotation, value.items(), source, output)
    elif isinstance(value, dict):
        args = get_args(annotation)
        for key, item in value.items():
            if raw and not isinstance(key, str):
                raise ValueError("Expected JSON input with string keys")
            _check_values(key, output=output)
            original = source.get(key) if isinstance(source, dict) else None
            _check_values(item, raw=raw, output=output, source=original, annotation=args[-1] if args else None)
    elif isinstance(value, (list, tuple, set, frozenset)):
        if isinstance(value, (set, frozenset)) and isinstance(source, list):
            # Sets can reorder entries or collapse True with 1 before we see them.
            keys = _number_keys(value)
            if any((number, not boolean) in keys for number, boolean in _number_keys(source) - keys):
                raise ValueError("Expected the declared boolean or numeric type")
            source = None
        args = get_args(annotation)
        for index, item in enumerate(value):
            original = source[index] if isinstance(source, list) and index < len(source) else None
            element = args[0] if args else None
            if isinstance(value, tuple) and index < len(args) and args[-1] is not Ellipsis:
                element = args[index]
            _check_values(item, raw=raw, output=output, source=original, annotation=element)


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
