import json
from collections.abc import Mapping
from contextvars import ContextVar
from dataclasses import fields, is_dataclass
from decimal import Decimal
from enum import Enum
from functools import lru_cache, partial
from inspect import signature
from math import isfinite
from typing import Annotated

import annotated_types as at
from pydantic import BaseModel, TypeAdapter
from pydantic._internal._serializers import serialize_sequence_via_list
from pydantic.json_schema import GenerateJsonSchema
from pydantic_core import PydanticKnownError, SchemaSerializer, SchemaValidator, core_schema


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


class _ProposalOverflow(OverflowError):
    """A proposed integer would change type in transit."""


def _check_values(value, *, raw=None, output=False):
    # A default or a validator can introduce a non-finite number even for valid JSON.
    if (isinstance(value, float) and not isfinite(value)) or (isinstance(value, Decimal) and not value.is_finite()):
        raise ValueError("Expected a finite number")
    # Check every proposal before the first dispatch. serde_json stores larger
    # integer tokens as floats, even when the rounded value compares equal.
    if raw == "proposal" and isinstance(value, int) and not -(2**63) <= value < 2**64:
        raise _ProposalOverflow("Use a string for large identifiers")
    if raw and isinstance(value, float):
        # MCP and custom models can supply decoded numbers directly. Pydantic
        # can round a midpoint differently when it builds a Decimal from JSON.
        from ._turn import Turn

        if not Turn.valid_model_json(str(value)):
            raise ValueError("Use a decimal string to preserve the amount")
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


def _boolean_shape(value):
    # Equality of a frozen record also compares its fields using True == 1.
    if isinstance(value, BaseModel):
        return tuple(_boolean_shape(getattr(value, name)) for name in type(value).model_fields), _boolean_shape(
            value.model_extra
        )
    if is_dataclass(value) and not isinstance(value, type):
        return tuple(_boolean_shape(getattr(value, field.name)) for field in fields(value) if field.compare)
    if isinstance(value, dict):
        return frozenset((_tag_member(k), _boolean_shape(v)) for k, v in value.items())
    if isinstance(value, (tuple, list)):
        return tuple(map(_boolean_shape, value))
    if isinstance(value, (set, frozenset)):
        return frozenset(map(_tag_member, value))
    return isinstance(value, bool)


def _tag_member(value):
    # Retain same-type deduplication while keeping booleans separate until the collision check.
    return _boolean_shape(value), value


def _distinct_members(entries):
    values = type(entries)(item for _, item in entries)
    if len(values) != len(entries):
        raise ValueError("Boolean and numeric set members must stay distinct")
    return values


class _Constructor(type):
    # Keep Pydantic's native model validation and union scoring.
    def __instancecheck__(self, value):
        return isinstance(value, self.model)

    def __call__(self, /, *args, **kwargs):
        if self.validator is None:
            return self.model(*args, **kwargs)
        # BaseModel.__init__ reads self.__pydantic_validator__, then replaces
        # the instance dict with validated fields. Leave the app's class alone.
        instance = self.model.__new__(self.model, *args, **kwargs)
        object.__setattr__(instance, "__pydantic_validator__", self.validator())
        self.model.__init__(instance, *args, **kwargs)
        return instance


def _uncached(cls, validator=None):
    return _Constructor(cls.__name__, (), {"model": cls, "validator": validator, "__new__": lambda _: cls.__new__(cls)})


def _closed_input(schema):
    # Respect an app's explicit extra policy, including "ignore".
    return (
        schema["type"] == "model"
        and not schema.get("root_model")
        and "extra_fields_behavior" not in (schema.get("config") or {})
    )


class _InputSchema(GenerateJsonSchema):
    def model_schema(self, schema):
        result = super().model_schema(schema)
        if _closed_input(schema) and result.get("type") == "object":
            result.setdefault("additionalProperties", False)
        return result


class _ModelSchema(GenerateJsonSchema):
    def generate(self, schema, mode="validation"):
        result = super().generate(schema, mode)
        for name, definition in result.get("$defs", {}).items():
            if isinstance(definition, dict) and definition.get("title") == name:
                del definition["title"]
        return result


class _ModelInputSchema(_InputSchema, _ModelSchema):
    """Close undeclared input fields only for arguments, never for results."""


def input_schema(inputs):
    return inputs.model_json_schema(schema_generator=_InputSchema)


def _direct_record(schema, closed):
    config = schema.get("config") or {}

    # Pydantic can bind the same key twice if a name is another field's alias.
    parent = schema
    record = schema if schema["type"] == "typed-dict" else schema["schema"]
    while "schema" in record and "fields" not in record:
        parent, record = record, record["schema"]
    members = record.get("fields", {})
    if isinstance(members, list):
        members = {field["name"]: field for field in members}
    aliases = set()
    renamed = set()
    owners = {}
    duplicates = set()
    for name, field in members.items():
        alias = field.get("validation_alias", name)
        paths = [[alias]] if isinstance(alias, str) else (alias if isinstance(alias[0], list) else [alias])
        for path in paths:
            key = path[0]
            if key != name:
                renamed.add(name)
                aliases.add(key)
            if owners.setdefault(tuple(path), name) != name:
                duplicates.add(key)

    if closed and aliases:
        # Let Pydantic select the winning spelling in the original input mode.
        # Track the other one by alias so it cannot mark a field as supplied.
        alternates = {}
        for name in renamed - aliases:
            alias = members[name]["validation_alias"]
            if isinstance(alias, str) and alias not in members and alias not in duplicates:
                alternates[alias if config.get("validate_by_alias") is False else name] = alias

        def extra_alias(key):
            if key not in alternates:
                raise PydanticKnownError("extra_forbidden")
            return alternates[key]

        def check_extras(result):
            values, extras, supplied = result
            if any(owners[(alias,)] not in supplied for alias in extras):
                raise PydanticKnownError("extra_forbidden")
            return values, None, supplied - extras.keys()

        if alternates:
            record["extra_behavior"] = "allow"
            record["extras_keys_schema"] = core_schema.no_info_plain_validator_function(extra_alias)
            parent["schema"] = core_schema.no_info_after_validator_function(check_extras, record)

    if config.get("validate_by_alias") is False:
        return schema

    def configured(names, keys):
        return {**schema, "config": {**config, "validate_by_name": names, "validate_by_alias": keys}}

    # An unaliased field still accepts its own name in alias-only mode.
    allow_names = config.get("validate_by_name") is not False
    overlap = aliases & members.keys()
    if not duplicates and (not allow_names or not overlap):
        return configured(allow_names, True)

    # Pick one original Pydantic schema for the entire record. Rewriting
    # individual keys can discard alternate spellings or nested alias paths.
    names_only = renamed - aliases
    aliases_only = aliases - members.keys()

    def spelling(value):
        if not isinstance(value, Mapping):
            return "names" if allow_names else "aliases"
        by_name = allow_names and bool(names_only & value.keys())
        by_alias = not allow_names or bool(aliases_only & value.keys())
        if by_alias and (by_name or duplicates & value.keys()):
            raise ValueError("Ambiguous field names and aliases")
        if not by_name and not by_alias and overlap & value.keys():
            raise ValueError("Ambiguous field names and aliases")
        return "aliases" if by_alias else "names"

    ref = schema.pop("ref", None)
    return core_schema.tagged_union_schema(
        {"names": configured(True, False), "aliases": configured(False, True)}, spelling, ref=ref
    )


def _validator(source, original, *, inputs=None, direct=False, fallback=False):
    # Check values at the conversion itself. After a set or dictionary is
    # built, Python may already have combined True with 1 or "01" with "1".
    changes = references = 0
    fallback_refs = False
    wire_locations = True
    can_rebuild = "_use_prebuilt" in signature(SchemaValidator).parameters

    def protect(node, fallback):
        nonlocal changes, references, fallback_refs, wire_locations
        if isinstance(node, list):
            return [protect(item, fallback) for item in node]
        if isinstance(node, tuple):
            return tuple(protect(item, fallback) for item in node)
        if not isinstance(node, dict):
            return node
        kind = node.get("type")
        # Field names can themselves be "default", "metadata" or "type".
        if not isinstance(kind, str):
            return {name: protect(field, fallback) for name, field in node.items()}
        # An internal name can be another field's wire alias. Do not guess which
        # model in a nested collection or union produced an ambiguous location.
        if kind in ("model", "dataclass", "typed-dict"):
            config = node.get("config") or {}
            if config.get("loc_by_alias") is False or config.get("validate_by_name"):
                wire_locations = False
        before = changes, references
        # An extra error here could silently remove a booking or replace its value.
        if inputs is not None and kind == "default" and node.get("on_error") in ("omit", "default"):
            fallback = True
        schema = {
            k: v if k in ("metadata", "serialization", "default", "config", "keys_schema") else protect(v, fallback)
            for k, v in node.items()
        }
        if kind == "definitions":
            # A shared alias can occur as a JSON key and as a value. Keep
            # the original definitions for keys, which Pydantic reads as strings.
            for item in schema["definitions"]:
                item["ref"] = "value:" + item["ref"]
            if fallback_refs:
                # The same model can also be used outside an explicit fallback.
                for item in protect(node["definitions"], True):
                    item["ref"] = "fallback:" + item["ref"]
                    schema["definitions"].append(item)
            schema["definitions"].extend(node["definitions"])
        elif kind == "definition-ref":
            references += 1
            fallback_refs |= fallback
            schema["schema_ref"] = ("fallback:" if fallback else "value:") + schema["schema_ref"]
        closed = inputs is not None and not fallback and _closed_input(schema)
        if closed:
            schema["config"] = {**(schema.get("config") or {}), "extra_fields_behavior": "forbid"}
        custom = inputs is not None and kind == "model" and schema.get("custom_init")
        # Direct callers can use either spelling inside records. The bound
        # function arguments already have unique wire names at the root.
        record = direct and kind in ("model", "dataclass", "typed-dict") and (custom or node.get("cls") is not inputs)
        if closed or custom or record:
            changes += 1
        if custom:
            schema["cls"] = _uncached(node["cls"], partial(_input_validator, node["cls"], direct, fallback))
        elif (
            not can_rebuild
            and node is not source
            and kind in ("model", "dataclass")
            and before != (changes, references)
        ):
            schema["cls"] = _uncached(schema["cls"])
        if record:
            return _direct_record(schema, closed)
        if kind in ("set", "frozenset"):
            changes += 1
            items = schema.get("items_schema") or core_schema.any_schema()
            schema["items_schema"] = core_schema.no_info_after_validator_function(_tag_member, items)
            return core_schema.no_info_after_validator_function(_distinct_members, schema, ref=schema.pop("ref", None))
        if kind == "dict" and schema.get("keys_schema"):
            # Let Pydantic validate keys in their original mode. Wrapping the
            # whole dictionary before validation loses JSON key semantics.
            changes += 1
            keys = schema["keys_schema"]
            # Direct Python calls can supply booleans even as keys.
            key = core_schema.json_or_python_schema(keys, protect(keys, fallback))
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
        changes += 1
        return core_schema.no_info_wrap_validator_function(_distinct_value, schema, ref=schema.pop("ref", None))

    schema = protect(source, fallback)
    validator = original
    if changes:
        # Existing nested model validators do not contain the checks above.
        # The Pydantic version bundled with Pyodide lacks this constructor option.
        validator = SchemaValidator(schema, _use_prebuilt=False) if can_rebuild else SchemaValidator(schema)
    return validator, wire_locations


def _input_validator(inputs, direct, fallback=False):
    return _input_checks(inputs, direct, fallback)[0]


@lru_cache
def _input_checks(inputs, direct, fallback):
    return _validator(
        inputs.__pydantic_core_schema__, inputs.__pydantic_validator__, inputs=inputs, direct=direct, fallback=fallback
    )


def output_checks(adapter):
    return _validator(adapter.core_schema, adapter.validator)


def output_validator(adapter):
    return output_checks(adapter)[0]


def validate_output(adapter, raw, *, by_name=None):
    return output_validator(adapter).validate_json(raw, strict=True, by_name=by_name)


def input_issue(inputs, error):
    issues = error.errors(include_input=False, include_context=False, include_url=False)
    if not issues:
        return {}
    code = issues[0]["type"]
    path = issues[0]["loc"]
    # An undecodable document cannot be included in the next turn receipt.
    if code == "json_invalid" and not path:
        return None
    _, wire_locations = _input_checks(inputs, False, False)
    if not wire_locations or not path:
        return {}
    return _issue(code, path)


def answer_issues(error):
    issues = error.errors(include_input=False, include_context=False, include_url=False)
    return [_issue(i["type"], i["loc"]) for i in issues[:3] if 0 < len(i["loc"]) <= 8]


def _issue(code, path):
    issue = {"path": path}
    if code in ("int_type", "float_type", "bool_type", "string_type", "list_type", "dict_type", "model_type"):
        issue["kind"] = "type"
    elif code in ("date_parsing", "date_from_datetime_parsing"):
        issue["kind"] = "format"
    elif code in ("enum", "literal_error"):
        issue["kind"] = "choice"
    elif code in (
        "greater_than",
        "greater_than_equal",
        "less_than",
        "less_than_equal",
        "too_long",
        "too_short",
        "string_too_long",
        "string_too_short",
    ):
        issue["kind"] = "range"
    return issue


def validate_arguments(inputs, args, *, direct=False, proposal=False):
    validator = _input_validator(inputs, direct)
    if direct and not proposal:
        parsed = validator.validate_python(args)
    else:
        # A direct approval can resume an MCP proposal. Both receive JSON dates, enums and tuples.
        # Parsing fresh isolates the original proposal from mutating validators.
        try:
            _check_values(args, raw="proposal" if proposal else "input")
            # Match the key order of saved proposals when an approval revalidates the input.
            raw = json.dumps(args, allow_nan=False, sort_keys=True)
        except (TypeError, RecursionError) as exc:
            raise ValueError("Expected JSON input") from exc
        # Direct callers can opt into conversions per field. Remote inputs are always strict.
        parsed = validator.validate_json(raw, strict=None if direct else True)
    _check_values(parsed)
    return parsed


_in_wrap_serializer = ContextVar("in_wrap_serializer", default=False)


def _wrap_serializer(function, *args):
    # An application's handler can inspect or replace intermediate values.
    # Only its declared return value is output, even for shared model references.
    token = _in_wrap_serializer.set(True)
    try:
        return function(*args)
    finally:
        _in_wrap_serializer.reset(token)


class _MissingNumber(float):
    # Pydantic stringifies dictionary keys, including each part of a tuple
    # key. Preserve the original spelling there. Only JSON values are numeric.
    def __str__(self):
        return str(None)


def _require_number(value, handler):
    # Raising here lets a union retry another serializer. Keep invalid nulls
    # visible to the same JSON check that rejects NaN and infinities.
    if value is None and not _in_wrap_serializer.get():
        return _MissingNumber("nan")
    return handler(value)


def _choices(schema):
    return [choice[0] if isinstance(choice, tuple) else choice for choice in schema["choices"]]


@lru_cache
def _serializer(adapter):
    # Keep NaN and infinities distinct from legitimate nulls until the JSON check.
    # Nested models have their own config, including inside arrays and unions.
    config = {"ser_json_inf_nan": "constants"}
    can_rebuild = "_use_prebuilt" in signature(SchemaSerializer).parameters

    definitions = {item["ref"]: item for item in adapter.core_schema.get("definitions", ())}
    candidates = {}
    numbers = {}

    def numeric(schema):
        if "serialization" in schema:
            return False
        kind = schema.get("type")
        if kind == "definition-ref":
            ref = schema["schema_ref"]
            # Resolve each shared alias once. A cycle cannot prove a number.
            if ref in definitions and ref not in numbers:
                numbers[ref] = False
                numbers[ref] = numeric(definitions[ref])
            return numbers.get(ref, False)
        if kind in ("float", "int", "decimal"):
            return True
        if kind == "union":
            return all(numeric(choice) for choice in _choices(schema))
        if kind == "literal":
            values = schema["expected"]
        elif kind == "enum":
            values = [member.value for member in schema["members"]]
        else:
            return False
        return all(type(value) in (int, float, Decimal) for value in values)

    def configure(node, required=True, *, candidate=False):
        if isinstance(node, (list, tuple)):
            return type(node)(configure(item, required, candidate=candidate) for item in node)
        if not isinstance(node, dict):
            return node
        kind = node.get("type")
        if not isinstance(kind, str):
            return {name: configure(field, required) for name, field in node.items()}
        # Pydantic can try a union branch before choosing another one. A numeric
        # type in a candidate branch alone does not establish the output type.
        # A serializer or computed field declares its own return contract.
        # A single compound branch cannot compete with a scalar for
        # a nested null. Ambiguous containers must retain native fallback.
        ambiguous = (
            kind == "union"
            and sum(
                choice["type"] not in ("str", "int", "float", "bool", "none") or "serialization" in choice
                for choice in _choices(node)
            )
            > 1
        )
        schema = {
            k: v
            if k in ("metadata", "default", "config")
            else configure(
                v,
                k == "return_schema" or (required and not (ambiguous and k == "choices")),
                candidate=kind == "union" and k == "choices",
            )
            for k, v in node.items()
        }
        serializer = schema.get("serialization")
        if (
            isinstance(serializer, dict)
            and serializer.get("type") == "function-wrap"
            and serializer["function"] is not serialize_sequence_via_list
        ):
            serializer["function"] = partial(_wrap_serializer, serializer["function"])
        # The same definition can be required in one field and tentative in
        # a union. Keep the tentative version separate, including recursive refs.
        ref = node.get("schema_ref") if kind == "definition-ref" else None
        if ref in definitions and (not required or (candidate and numeric(node))):
            key = "candidate:" + ref
            if key not in candidates:
                candidates[key] = None
                candidates[key] = {**configure(definitions[ref], False), "ref": key}
            schema["schema_ref"] = key
        if required and not candidate and kind != "definition-ref" and numeric(node):
            schema["serialization"] = core_schema.wrap_serializer_function_ser_schema(_require_number)
        if kind in ("model", "dataclass", "typed-dict"):
            schema["config"] = {**(node.get("config") or {}), **config}
            if not can_rebuild and "cls" in node:
                schema["cls"] = _uncached(node["cls"])
        return schema

    schema = configure(adapter.core_schema)
    if candidates:
        schema["definitions"].extend(candidates.values())
    if can_rebuild:
        return SchemaSerializer(schema, config, _use_prebuilt=False)
    return SchemaSerializer(schema, config)


def dump_result(adapter, value, *, by_alias=None):
    from ._turn import Turn

    _check_values(value, output=True)
    # A Python dictionary would already have lost colliding serialized keys.
    text = _serializer(adapter).to_json(value, by_alias=by_alias).decode()
    if not Turn.valid_app_json(text):
        raise ValueError("Expected a finite number and unambiguous JSON output")
    return text
