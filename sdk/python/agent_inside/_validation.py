import json
from collections.abc import Mapping
from dataclasses import fields, is_dataclass
from decimal import Decimal
from enum import Enum
from functools import lru_cache, partial
from inspect import signature
from math import isfinite
from typing import Annotated

import annotated_types as at
from pydantic import BaseModel, TypeAdapter
from pydantic.json_schema import GenerateJsonSchema
from pydantic_core import MISSING, PydanticKnownError, SchemaSerializer, SchemaValidator, core_schema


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
    can_rebuild = "_use_prebuilt" in signature(SchemaValidator).parameters

    def protect(node, fallback):
        nonlocal changes, references, fallback_refs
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
    if not changes:
        return original
    # Existing nested model validators do not contain the checks above.
    # The Pydantic version bundled with Pyodide lacks this constructor option.
    if can_rebuild:
        return SchemaValidator(schema, _use_prebuilt=False)
    return SchemaValidator(schema)


@lru_cache
def _input_validator(inputs, direct, fallback=False):
    return _validator(
        inputs.__pydantic_core_schema__, inputs.__pydantic_validator__, inputs=inputs, direct=direct, fallback=fallback
    )


def output_validator(adapter):
    return _validator(adapter.core_schema, adapter.validator)


def validate_output(adapter, raw, *, by_name=None):
    return output_validator(adapter).validate_json(raw, strict=True, by_name=by_name)


def validate_arguments(inputs, args, *, direct=False, proposal=False):
    validator = _input_validator(inputs, direct)
    if direct and not proposal:
        parsed = validator.validate_python(args)
    else:
        # A direct approval can resume an MCP proposal. Both receive JSON dates, enums and tuples.
        # Parsing fresh isolates the original proposal from mutating validators.
        try:
            _check_values(args, raw=True)
            # Match the key order of saved proposals when an approval revalidates the input.
            raw = json.dumps(args, allow_nan=False, sort_keys=True)
        except (TypeError, RecursionError) as exc:
            raise ValueError("Expected JSON input") from exc
        # Direct callers can opt into conversions per field. Remote inputs are always strict.
        parsed = validator.validate_json(raw, strict=None if direct else True)
    _check_values(parsed)
    return parsed


@lru_cache
def _serializer(adapter):
    # Keep NaN and infinities distinct from legitimate nulls until the JSON check.
    # Nested models have their own config, including inside arrays and unions.
    config = {"ser_json_inf_nan": "constants"}
    can_rebuild = "_use_prebuilt" in signature(SchemaSerializer).parameters

    def configure(node):
        if isinstance(node, (list, tuple)):
            return type(node)(configure(item) for item in node)
        if not isinstance(node, dict):
            return node
        kind = node.get("type")
        if not isinstance(kind, str):
            return {name: configure(field) for name, field in node.items()}
        schema = {k: v if k in ("metadata", "default", "config") else configure(v) for k, v in node.items()}
        if kind in ("model", "dataclass", "typed-dict"):
            schema["config"] = {**(node.get("config") or {}), **config}
            if not can_rebuild and "cls" in node:
                schema["cls"] = _uncached(node["cls"])
        return schema

    schema = configure(adapter.core_schema)
    if can_rebuild:
        return SchemaSerializer(schema, config, _use_prebuilt=False)
    return SchemaSerializer(schema, config)


_OMISSION_CACHE = object()
_OMISSION_ACTIVE = object()


def _schema_definitions(schema):
    definitions = {}
    pending = [schema]
    seen = set()
    while pending:
        item = pending.pop()
        if type(item) is dict:
            if id(item) in seen:
                continue
            seen.add(id(item))
            if item.get("type") == "definitions" and type(item.get("definitions")) is list:
                for definition in item["definitions"]:
                    if type(definition) is dict and definition.get("ref"):
                        definitions[definition["ref"]] = definition
            pending.extend(value for key, value in item.items() if key not in ("config", "default", "metadata"))
        elif type(item) is list:
            pending.extend(item)
    return definitions


def _union_choices(schema):
    choices = schema.get("choices", [])
    if type(choices) is dict:
        return list(choices.values())
    if type(choices) is not list:
        return []
    return [
        choice[0] if type(choice) in (list, tuple) and len(choice) == 2 and type(choice[0]) is dict else choice
        for choice in choices
    ]


def _transparent_inner(schema, definitions, depth=0):
    while type(schema) is dict and depth < 100:
        kind = schema.get("type")
        if kind == "definition-ref":
            schema = definitions.get(schema.get("schema_ref"))
        elif kind in (
            "definitions",
            "default",
            "json",
            "function-before",
            "function-after",
            "function-wrap",
            "custom-error",
        ):
            schema = schema.get("schema")
        elif kind == "chain":
            steps = schema.get("steps", [])
            schema = steps[-1] if steps else None
        else:
            return schema
        depth += 1
    return None


def _input_allows_none(schema, definitions, depth=0, active=None, cache=None):
    schema = _transparent_inner(schema, definitions, depth)
    if type(schema) is not dict:
        return True
    key = id(schema)
    active = set() if active is None else active
    cache = {} if cache is None else cache
    if key in cache:
        return cache[key]
    if key in active:
        return False
    active.add(key)
    kind = schema.get("type")
    if kind in ("none", "nullable", "any"):
        result = True
    elif kind in ("union", "tagged-union"):
        result = any(
            _input_allows_none(choice, definitions, depth + 1, active, cache) for choice in _union_choices(schema)
        )
    elif kind == "literal":
        result = None in schema.get("expected", [])
    elif kind in ("lax-or-strict", "json-or-python"):
        names = ("lax_schema", "strict_schema") if kind == "lax-or-strict" else ("json_schema", "python_schema")
        result = any(_input_allows_none(schema.get(name), definitions, depth + 1, active, cache) for name in names)
    else:
        result = False
    active.discard(key)
    cache[key] = result
    return result


def _omissible_output_uncached(schema, definitions, depth=0):
    while type(schema) is dict and depth < 100:
        kind = schema.get("type")
        if kind == "missing-sentinel" or (kind == "default" and schema.get("default") is MISSING):
            return True
        if kind == "definition-ref":
            schema = definitions.get(schema.get("schema_ref"))
        elif kind in (
            "default",
            "definitions",
            "json",
            "function-before",
            "function-after",
            "function-wrap",
            "custom-error",
        ):
            schema = schema.get("schema")
        elif kind == "chain":
            steps = schema.get("steps", [])
            schema = steps[-1] if steps else None
        elif kind in ("union", "tagged-union"):
            return any(_omissible_output(choice, definitions, depth + 1) for choice in _union_choices(schema))
        elif kind == "any":
            return True
        else:
            return False
        depth += 1
    return False


def _omissible_output(schema, definitions, depth=0):
    if type(schema) is not dict:
        return False
    cache = definitions.setdefault(_OMISSION_CACHE, {})
    key = id(schema)
    if key in cache:
        return cache[key]
    active = definitions.setdefault(_OMISSION_ACTIVE, set())
    if key in active:
        return False
    active.add(key)
    try:
        cache[key] = _omissible_output_uncached(schema, definitions, depth)
    finally:
        active.discard(key)
    return cache[key]


def _any_schema():
    return {"type": "any"}


def _serialized_key_shape(schema):
    # Object keys are always strings in JSON. Rewrite key types into their
    # serialized representation: None becomes "None", booleans and numbers in
    # literals become their string forms, and wrappers recurse.
    kind = schema.get("type")
    if kind == "none":
        return {"type": "literal", "expected": ["None"]}
    if kind == "nullable" and type(schema.get("schema")) is dict:
        return {
            "type": "union",
            "choices": [{"type": "literal", "expected": ["None"]}, _serialized_key_shape(schema["schema"])],
        }
    if kind == "union" and type(schema.get("choices")) is list:
        return {
            "type": "union",
            "choices": [
                _serialized_key_shape(choice) if type(choice) is dict else {"type": "str"}
                for choice in schema["choices"]
            ],
        }
    if kind == "definition-ref":
        return schema
    if kind != "literal":
        # Compound keys serialize into strings their input validators do not
        # accept, such as tuple keys becoming "1,2". Keys only gate union
        # branch selection, never numeric output, so stay permissive.
        return {"type": "str"}
    expected = []
    for value in schema.get("expected", []):
        if type(value) is str:
            expected.append(value)
        elif type(value) is bool:
            expected.append("true" if value else "false")
        elif type(value) in (int, float):
            expected.append(str(value))
        elif value is None:
            expected.append("None")
        else:
            return {"type": "str"}
    return {"type": "literal", "expected": expected}


def _serialized_key_schema(schema, transform):
    schema = transform(schema)
    if type(schema) is not dict:
        return schema
    return _serialized_key_shape(schema)


def _record_output_schema(schema, inner, fields, computed_fields, definitions, by_alias, transform):
    kind = schema.get("type")
    config = schema.get("config", {})
    if by_alias is None:
        use_alias = bool(config.get("serialize_by_alias", False)) if kind in ("model", "dataclass") else False
    else:
        use_alias = by_alias
    output_fields = {}
    ambiguous = False

    def add(name, field_schema, *, required):
        nonlocal ambiguous
        if name is None:
            return
        if name in output_fields:
            ambiguous = True
        output_fields[name] = {
            "type": "typed-dict-field",
            "schema": field_schema,
            "required": required,
        }

    allow_extras = config.get("extra_fields_behavior") == "allow" or schema.get("extra_behavior") == "allow"
    for name, field in fields:
        if field.get("serialization_exclude") is True or field.get("init_only") is True:
            continue
        alias = field.get("serialization_alias")
        emitted = (name if alias is None else alias) if use_alias else name
        if allow_extras and "serialization_exclude_if" in field:
            # A conditional field can be absent while an extra occupies its key.
            # A key is unambiguous only when validation always consumes it as the
            # field itself: the plain field name with no active validation alias,
            # or a single-string validation alias, which pydantic resolves before
            # extras. Alias choices can shadow lower-priority keys, and the field
            # name remains an extra when an alias is active, so those stay
            # ambiguous and the numeric constraint must be dropped.
            validation_alias = field.get("validation_alias")
            alias_active = validation_alias is not None and config.get("validate_by_alias") is not False
            if not alias_active or validation_alias == name:
                consumed = emitted == name
            elif type(validation_alias) is str:
                consumed = emitted == validation_alias
            else:
                consumed = False
            if not consumed:
                continue
        required = (
            field.get("required", True) is not False
            and "serialization_exclude_if" not in field
            and not _omissible_output(field.get("schema"), definitions)
            and not (kind == "typed-dict" and field.get("validation_alias") is not None)
        )
        add(
            emitted,
            transform(field.get("schema", _any_schema())),
            required=required,
        )
    for field in computed_fields or []:
        name = field.get("property_name")
        alias = field.get("alias")
        emitted = (name if alias is None else alias) if use_alias else name
        return_schema = field.get("return_schema", _any_schema())
        omissible = _omissible_output(return_schema, definitions) or "serialization_exclude_if" in field
        if allow_extras and omissible:
            continue
        add(
            emitted,
            transform(return_schema),
            required=not omissible,
        )
    if ambiguous:
        return _any_schema()
    result = {
        "type": "typed-dict",
        "fields": output_fields,
        "extra_behavior": "allow"
        if config.get("extra_fields_behavior") == "allow" or schema.get("extra_behavior") == "allow"
        else "ignore",
    }
    extras = inner.get("extras_schema") if type(inner) is dict else schema.get("extras_schema")
    if result["extra_behavior"] == "allow" and type(extras) is dict:
        result["extras_schema"] = transform(extras)
    if schema.get("ref"):
        result["ref"] = schema["ref"]
    return result


def _primitive_value_schema(values):
    # Serialized output can only be one of the exact members, so widening numeric
    # members to their type cannot accept invalid output. It does keep strict
    # primitive distinctions: pydantic literals accept True as 1 even in strict
    # mode, and enum input validation expects pre-serialization member objects.
    # Exotic members serialize into other representations; stay permissive there.
    types = []
    others = []
    for value in values:
        if type(value) is int and value in (0, 1):
            # Exact matching is impossible here: pydantic literals accept True
            # as 1 even in strict mode, so only the strict type distinction
            # keeps boolean input from matching.
            types.append({"type": "int"})
        elif type(value) is float and value in (0.0, 1.0):
            types.append({"type": "float"})
        elif type(value) is Decimal:
            types.append({"type": "decimal"})
        elif type(value) in (int, float, str, bool) or value is None:
            others.append(value)
        else:
            return _any_schema()
    choices = []
    for item in types:
        if item not in choices:
            choices.append(item)
    if others:
        choices.append({"type": "literal", "expected": others})
    if not choices:
        return _any_schema()
    return choices[0] if len(choices) == 1 else {"type": "union", "choices": choices}


def _tag_ref(result, schema):
    ref = schema.get("ref")
    if not ref or result.get("ref") in (None, ref):
        if ref and "ref" not in result:
            result["ref"] = ref
        return result
    # A serializer return schema can already carry another definition's
    # reference. Both identities must survive or the definition is never filled.
    tagged = dict(result)
    tagged["ref"] = ref
    return tagged


def _transform_output_schema(schema, definitions, by_alias, cache, numeric_temporal=frozenset()):
    # Temporal serialization formats are configuration-dependent. Track which
    # temporal kinds serialize numerically under the nearest enclosing config
    # so validation accepts exactly the representations serialization can emit.
    if type(schema) is not dict:
        return _any_schema()
    config = schema.get("config")
    if type(config) is dict:
        temporal = config.get("ser_json_temporal")
        if type(temporal) is str:
            inherited = numeric_temporal - {"date", "time", "datetime", "timedelta"}
            numeric = {"date", "time", "datetime", "timedelta"} if temporal in ("milliseconds", "seconds") else set()
            numeric_temporal = frozenset(inherited | numeric)
        delta = config.get("ser_json_timedelta")
        if delta == "float":
            numeric_temporal = frozenset(numeric_temporal | {"timedelta"})
        elif type(delta) is str:
            numeric_temporal = frozenset(numeric_temporal - {"timedelta"})
    key = (id(schema), numeric_temporal)
    if key in cache:
        return cache[key]
    serialization = schema.get("serialization")
    function = serialization.get("function") if type(serialization) is dict else None
    builtin_sequence = (
        getattr(function, "__module__", None) == "pydantic._internal._serializers"
        and getattr(function, "__qualname__", None) == "serialize_sequence_via_list"
    )
    if type(serialization) is dict and not builtin_sequence:
        return_schema = serialization.get("return_schema")
        if type(return_schema) is not dict:
            result = _any_schema()
        else:
            result = _transform_output_schema(return_schema, definitions, by_alias, cache, numeric_temporal)
            if serialization.get("when_used") in ("unless-none", "json-unless-none") and _input_allows_none(
                schema, definitions
            ):
                result = {"type": "union", "choices": [result, {"type": "none"}]}
        result = _tag_ref(result, schema)
        cache[key] = result
        return result

    def transform(item):
        return _transform_output_schema(item, definitions, by_alias, cache, numeric_temporal)

    kind = schema.get("type")
    if kind == "definition-ref":
        result = {"type": "definition-ref", "schema_ref": schema.get("schema_ref")}
    elif kind == "definitions":
        result = {
            "type": "definitions",
            "schema": transform(schema.get("schema")),
            "definitions": [transform(definition) for definition in schema.get("definitions", [])],
        }
    elif kind in ("default", "missing-sentinel", "function-before", "function-after", "function-wrap", "custom-error"):
        result = transform(schema.get("schema"))
    elif kind == "chain":
        steps = schema.get("steps", [])
        result = transform(steps[-1]) if steps else _any_schema()
    elif kind == "lax-or-strict":
        result = transform(schema.get("strict_schema"))
    elif kind == "json-or-python":
        result = transform(schema.get("json_schema"))
    elif kind == "json":
        result = transform(schema.get("schema"))
    elif kind == "model":
        inner = _transparent_inner(schema.get("schema"), definitions)
        if schema.get("config", {}).get("polymorphic_serialization"):
            result = _any_schema()
        elif schema.get("root_model"):
            result = transform(inner)
        elif type(inner) is dict and inner.get("type") == "model-fields":
            result = _record_output_schema(
                schema,
                inner,
                inner.get("fields", {}).items(),
                inner.get("computed_fields", []),
                definitions,
                by_alias,
                transform,
            )
        else:
            result = _any_schema()
    elif kind == "dataclass":
        inner = _transparent_inner(schema.get("schema"), definitions)
        if type(inner) is dict and inner.get("type") == "dataclass-args":
            result = _record_output_schema(
                schema,
                inner,
                ((field.get("name"), field) for field in inner.get("fields", [])),
                inner.get("computed_fields", []),
                definitions,
                by_alias,
                transform,
            )
        else:
            result = _any_schema()
    elif kind == "typed-dict":
        result = _record_output_schema(
            schema,
            schema,
            schema.get("fields", {}).items(),
            schema.get("computed_fields", []),
            definitions,
            by_alias,
            transform,
        )
    elif kind in ("list", "set", "frozenset", "generator", "deque"):
        result = {"type": "list"}
        if type(schema.get("items_schema")) is dict:
            result["items_schema"] = transform(schema["items_schema"])
    elif kind == "tuple":
        items = schema.get("items_schema", [])
        nested_variadic = any(
            type(item) is dict and item.get("type") == "tuple" and item.get("variadic_item_index") is not None
            for item in items
        )
        if nested_variadic:
            choices = [
                {
                    "type": "tuple",
                    "items_schema": [transform(item) for item in items],
                }
            ]
            for position, item in enumerate(items):
                if type(item) is not dict or item.get("type") != "tuple":
                    continue
                inner_items = item.get("items_schema", [])
                inner_variadic = item.get("variadic_item_index")
                if type(inner_variadic) is not int or inner_variadic >= len(inner_items):
                    continue
                flattened = {
                    "type": "tuple",
                    "items_schema": [
                        *map(transform, items[:position]),
                        *map(transform, inner_items[:inner_variadic]),
                        transform(inner_items[inner_variadic]),
                        *map(transform, inner_items[inner_variadic + 1 :]),
                        *map(transform, items[position + 1 :]),
                    ],
                    "variadic_item_index": position + inner_variadic,
                }
                choices.append(flattened)
                break
            result = {"type": "union", "choices": choices}
        else:
            result = {
                "type": "tuple",
                "items_schema": [transform(item) for item in items],
            }
            if "variadic_item_index" in schema:
                result["variadic_item_index"] = schema["variadic_item_index"]
    elif kind == "named-tuple":
        result = {
            "type": "named-tuple",
            "cls": schema.get("cls"),
            "fields": [
                {"type": "named-tuple-field", "name": field.get("name"), "schema": transform(field.get("schema"))}
                for field in schema.get("fields", [])
            ],
        }
    elif kind in ("dict", "frozendict", "ordered-dict", "counter"):
        result = {
            "type": "dict",
            "keys_schema": _serialized_key_schema(schema.get("keys_schema", _any_schema()), transform),
            "values_schema": transform(schema.get("values_schema", _any_schema())),
        }
    elif kind in ("nullable",):
        result = {"type": "nullable", "schema": transform(schema.get("schema"))}
    elif kind in ("union", "tagged-union"):
        result = {"type": "union", "choices": [transform(choice) for choice in _union_choices(schema)]}
    elif kind == "literal":
        result = _primitive_value_schema(
            [value.value if isinstance(value, Enum) else value for value in schema.get("expected", [])]
        )
    elif kind == "enum":
        result = _primitive_value_schema([member.value for member in schema.get("members", [])])
        if schema.get("ref"):
            result["ref"] = schema["ref"]
    elif kind in ("date", "time", "datetime", "timedelta") and kind in numeric_temporal:
        # Numeric temporal output does not round-trip through input validation.
        result = {"type": "union", "choices": [{"type": kind}, {"type": "int"}, {"type": "float"}]}
    elif kind in (
        "any",
        "none",
        "bool",
        "int",
        "float",
        "decimal",
        "fraction",
        "str",
        "bytes",
        "date",
        "time",
        "datetime",
        "timedelta",
        "uuid",
        "url",
        "multi-host-url",
        "complex",
    ):
        result = {"type": kind}
        if kind in ("time", "datetime", "timedelta") and schema.get("microseconds_precision"):
            result["microseconds_precision"] = schema["microseconds_precision"]
    else:
        result = _any_schema()
    result = _tag_ref(result, schema)
    cache[key] = result
    return result


def _numeric_null_error(errors):
    return any(
        error.get("input") is None and error.get("type") in ("int_type", "float_type", "decimal_type")
        for error in errors
    )


_STRICT_SCALARS = {"bool", "float", "int", "str"}


def _strict_output_scalars(schema):
    # JSON output preserves primitive distinctions, unlike Python input validation.
    # Keys stay lax because object keys are always strings in JSON. A definition
    # used in key positions is duplicated as a lax copy so that value positions
    # keep the strict primitive distinction.
    definitions = {}
    scanned = set()

    def collect(node):
        if type(node) is dict:
            if id(node) in scanned:
                return
            scanned.add(id(node))
            if node.get("type") == "definitions" and type(node.get("definitions")) is list:
                for definition in node["definitions"]:
                    if type(definition) is dict and definition.get("ref"):
                        definitions[definition["ref"]] = definition
            for name, value in node.items():
                if name not in ("metadata", "config", "default"):
                    collect(value)
        elif type(node) is list:
            if id(node) in scanned:
                return
            scanned.add(id(node))
            for item in node:
                collect(item)

    collect(schema)

    key_refs = set()
    key_scanned = set()

    def scan_keys(node, in_keys):
        if type(node) is dict:
            state = (id(node), in_keys)
            if state in key_scanned:
                return
            key_scanned.add(state)
            if node.get("type") == "definition-ref":
                if in_keys:
                    ref = node.get("schema_ref")
                    if ref not in key_refs:
                        key_refs.add(ref)
                        target = definitions.get(ref)
                        if target is not None:
                            scan_keys(target, True)
                return
            for name, value in node.items():
                if name not in ("metadata", "config", "default"):
                    scan_keys(value, in_keys or name == "keys_schema")
        elif type(node) is list:
            if id(node) in key_scanned:
                return
            key_scanned.add(id(node))
            for item in node:
                scan_keys(item, in_keys)

    scan_keys(schema, False)
    memo = {}

    def walk(node, in_keys):
        if type(node) is list:
            key = (id(node), in_keys)
            if key in memo:
                return memo[key]
            result = []
            memo[key] = result
            result.extend(walk(item, in_keys) for item in node)
            return result
        if type(node) is not dict:
            return node
        key = (id(node), in_keys)
        if key in memo:
            return memo[key]
        result = dict(node)
        memo[key] = result
        for name, value in node.items():
            if name in ("metadata", "config", "default"):
                continue
            if type(value) in (dict, list):
                result[name] = walk(value, in_keys or name == "keys_schema")
        if result.get("type") == "definition-ref" and in_keys and result.get("schema_ref") in key_refs:
            result["schema_ref"] = "key:" + result["schema_ref"]
        if (
            not in_keys
            and type(result.get("type")) is str
            and result["type"] in _STRICT_SCALARS
            and not result.get("strict")
        ):
            result["strict"] = True
        return result

    result = walk(schema, False)
    if key_refs:
        copies = []
        for ref in sorted(key_refs):
            target = definitions.get(ref)
            if target is None:
                continue
            copy = walk(target, True)
            copy = dict(_serialized_key_shape(copy))
            copy["ref"] = "key:" + ref
            copies.append(copy)

        injected = set()

        def inject(node):
            if type(node) is dict:
                if id(node) in injected:
                    return
                injected.add(id(node))
                if node.get("type") == "definitions" and type(node.get("definitions")) is list:
                    existing = {definition.get("ref") for definition in node["definitions"] if type(definition) is dict}
                    node["definitions"] = list(node["definitions"]) + [
                        copy for copy in copies if copy.get("ref") not in existing
                    ]
                for value in node.values():
                    inject(value)
            elif type(node) is list:
                if id(node) in injected:
                    return
                injected.add(id(node))
                for item in node:
                    inject(item)

        inject(result)
    return result


def _structure_key(node, memo):
    # Identity fallback for objects without meaningful equality keeps deduplication sound.
    if type(node) is dict:
        key = id(node)
        if key not in memo:
            memo[key] = "dict", tuple(sorted((name, _structure_key(value, memo)) for name, value in node.items()))
        return memo[key]
    if type(node) is list:
        key = id(node)
        if key not in memo:
            memo[key] = "list", tuple(_structure_key(item, memo) for item in node)
        return memo[key]
    try:
        hash(node)
        return "value", node
    except TypeError:
        return "object", id(node)


def _flatten_output_unions(schema):
    # Smart unions revalidate every choice, so converging unions cost exponential
    # time when the same reference appears once per branch. Union validation is
    # associative: inline plain unions can be flattened and duplicate choices
    # removed. References stay intact so shared definitions are validated once.
    memo = {}

    def rewrite(node):
        if type(node) is list:
            key = id(node)
            if key in memo:
                return memo[key]
            result = []
            memo[key] = result
            result.extend(rewrite(item) for item in node)
            return result
        if type(node) is not dict:
            return node
        key = id(node)
        if key in memo:
            return memo[key]
        result = dict(node)
        memo[key] = result
        for name, value in node.items():
            if name in ("metadata", "config", "default"):
                continue
            if type(value) in (dict, list):
                result[name] = rewrite(value)
        if node.get("type") == "union" and type(node.get("choices")) is list:
            flat = []
            for choice in result["choices"]:
                if (
                    type(choice) is dict
                    and choice.get("type") == "union"
                    and type(choice.get("choices")) is list
                    and set(choice.keys()) <= {"type", "choices", "ref", "metadata"}
                ):
                    flat.extend(choice["choices"])
                else:
                    flat.append(choice)
            seen = set()
            choices = []
            structure_memo = {}
            for choice in flat:
                if type(choice) is dict:
                    if choice.get("type") == "definition-ref":
                        key = "ref", choice.get("schema_ref")
                    elif set(choice.keys()) <= {"type", "strict"}:
                        key = "leaf", choice.get("type"), choice.get("strict")
                    else:
                        key = _structure_key(choice, structure_memo)
                else:
                    key = "obj", id(choice)
                if key in seen:
                    continue
                seen.add(key)
                choices.append(choice)
            result["choices"] = choices
        return result

    return rewrite(schema)


@lru_cache
def _output_json_validator(adapter, by_alias):
    try:
        definitions = _schema_definitions(adapter.core_schema)
        output_schema = _transform_output_schema(adapter.core_schema, definitions, by_alias, {})
        output_schema = _strict_output_scalars(output_schema)
        output_schema = _flatten_output_unions(output_schema)
        return SchemaValidator(output_schema)
    except Exception:
        return None


def dump_result(adapter, value, *, by_alias=None):
    from pydantic import ValidationError

    from ._turn import Turn

    _check_values(value, output=True)
    # A Python dictionary would already have lost colliding serialized keys.
    text = _serializer(adapter).to_json(value, by_alias=by_alias).decode()
    if not Turn.valid_app_json(text):
        raise ValueError("Expected unambiguous JSON output")
    # A serializer can also explicitly return None for a required numeric field.
    # Validate the emitted representation against the serialization schema. Use
    # Python validation because the JSON parser and tuple input strictness are
    # input-format concerns; null never coerces to a required number either way.
    validator = _output_json_validator(adapter, by_alias) if "null" in text else None
    if validator is not None:
        try:
            validator.validate_python(json.loads(text))
        except ValidationError as error:
            if _numeric_null_error(error.errors(include_input=True)):
                raise ValueError("Expected a finite number") from error
    return text
