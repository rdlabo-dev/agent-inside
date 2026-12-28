use super::types::{Schema, SchemaVisitor, Tool};
use serde::de::{Deserialize, Deserializer, Error, MapAccess, SeqAccess, Visitor};
use serde::ser::{Serialize, Serializer};
use serde_json::{Value, json};
use std::collections::HashSet;

const MAX_SAFE_INTEGER: i64 = 9_007_199_254_740_991;

// Zod repeats these formats as a pattern. Keep any other pattern.
const FORMAT_PATTERNS: [(&str, &str); 4] = [
    (
        "date",
        r"^(?:(?:\d\d[2468][048]|\d\d[13579][26]|\d\d0[48]|[02468][048]00|[13579][26]00)-02-29|\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\d|30)|(?:02)-(?:0[1-9]|1\d|2[0-8])))$",
    ),
    (
        "email",
        r"^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$",
    ),
    (
        "uuid",
        r"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$",
    ),
    (
        "uuid",
        r"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$",
    ),
];

pub(super) fn catalog(input: &str) -> Option<String> {
    let tools: Vec<Tool> = serde_json::from_str(input).ok()?;
    let mut names = HashSet::new();
    let mut entries = Vec::new();
    for tool in &tools {
        if !names.insert(tool.name.as_str()) {
            return None;
        }
        let description = match tool.action {
            true => format!(
                "Only propose a change the user explicitly requested. Never use this to look up values or guess a missing one: {}",
                tool.description.as_ref().unwrap_or(&tool.name)
            ),
            false => tool.description.clone().unwrap_or_default(),
        };
        entries.push(json!({"name":tool.name,"description":description}));
    }
    Some(Value::Array(entries).to_string())
}

pub(super) fn unconstrained(output: &str) -> bool {
    let Ok(mut schema) = serde_json::from_str::<Value>(output) else {
        return false;
    };
    let Some(fields) = schema.as_object_mut() else {
        return schema == true;
    };
    fields.remove("$schema");
    if fields.is_empty() {
        return true;
    }
    // The recursive union accepts every JSON value. Preserve any extra constraints or annotations.
    fields.len() == 1 && fields.get("anyOf").is_some_and(|union| {
        *union == json!([
            {"type":"string"}, {"type":"number"}, {"type":"boolean"}, {"type":"null"},
            {"type":"array","items":{"$ref":"#"}},
            {"type":"object","propertyNames":{"type":"string"},"additionalProperties":{"$ref":"#"}}
        ])
    })
}

/// Remove annotations that tell the model nothing. Validation keeps the original schema.
pub(super) fn compact(schema: &str, name: Option<&str>, output: bool) -> String {
    let Ok(mut node) = serde_json::from_str::<Schema>(schema) else {
        return schema.to_owned();
    };
    strip(&mut node, name, output);
    serde_json::to_string(&node).unwrap_or_else(|_| schema.to_owned())
}

// Generated titles only restate the key, such as "Guest Count" for guest_count.
fn repeats(title: &str, name: &str) -> bool {
    let letters = |text: &str| {
        text.chars()
            .filter(|c| c.is_alphanumeric())
            .flat_map(char::to_lowercase)
            .collect::<String>()
    };
    letters(title) == letters(name)
}

fn strip(schema: &mut Schema, name: Option<&str>, output: bool) {
    let Schema::Object(fields) = schema else {
        return;
    };
    let text = |key: &str| {
        fields.iter().find_map(|(k, v)| match v {
            Schema::Scalar(Value::String(v)) if k == key => Some(v.clone()),
            _ => None,
        })
    };
    let integer = text("type").is_some_and(|kind| kind == "integer");
    let format = text("format");
    fields.retain(|(key, value)| {
        let Schema::Scalar(value) = value else {
            return true;
        };
        !match key.as_str() {
            "$schema" => true,
            "title" => value
                .as_str()
                .zip(name)
                .is_some_and(|(title, name)| repeats(title, name)),
            "minimum" => integer && value.as_i64() == Some(-MAX_SAFE_INTEGER),
            "maximum" => integer && value.as_i64() == Some(MAX_SAFE_INTEGER),
            "pattern" => FORMAT_PATTERNS.iter().any(|(known, pattern)| {
                format.as_deref() == Some(known) && value.as_str() == Some(pattern)
            }),
            // The model reads results but never builds them.
            "additionalProperties" => output && *value == false,
            _ => false,
        }
    });
    // Visit schema positions only. Constants, defaults and examples are app data.
    for (key, value) in fields {
        match (key.as_str(), value) {
            (
                "properties" | "patternProperties" | "$defs" | "definitions" | "dependentSchemas",
                Schema::Object(entries),
            ) => {
                for (name, entry) in entries {
                    strip(entry, Some(name), output);
                }
            }
            (
                "items"
                | "prefixItems"
                | "additionalItems"
                | "additionalProperties"
                | "contains"
                | "not"
                | "if"
                | "then"
                | "else"
                | "propertyNames"
                | "unevaluatedItems"
                | "unevaluatedProperties"
                | "anyOf"
                | "allOf"
                | "oneOf",
                value,
            ) => match value {
                Schema::Array(entries) => {
                    for entry in entries {
                        strip(entry, None, output);
                    }
                }
                entry => strip(entry, None, output),
            },
            _ => {}
        }
    }
}

impl Serialize for Schema {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Schema::Object(fields) => {
                serializer.collect_map(fields.iter().map(|(key, value)| (key, value)))
            }
            Schema::Array(entries) => serializer.collect_seq(entries),
            Schema::Scalar(value) => value.serialize(serializer),
        }
    }
}

impl<'de> Deserialize<'de> for Schema {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        deserializer.deserialize_any(SchemaVisitor)
    }
}

impl<'de> Visitor<'de> for SchemaVisitor {
    type Value = Schema;

    fn expecting(&self, formatter: &mut std::fmt::Formatter) -> std::fmt::Result {
        formatter.write_str("a JSON Schema")
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Schema, A::Error> {
        let mut fields = Vec::new();
        while let Some(field) = map.next_entry()? {
            fields.push(field);
        }
        Ok(Schema::Object(fields))
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Schema, A::Error> {
        let mut entries = Vec::new();
        while let Some(entry) = seq.next_element()? {
            entries.push(entry);
        }
        Ok(Schema::Array(entries))
    }

    fn visit_bool<E: Error>(self, value: bool) -> Result<Schema, E> {
        Ok(Schema::Scalar(value.into()))
    }

    fn visit_i64<E: Error>(self, value: i64) -> Result<Schema, E> {
        Ok(Schema::Scalar(value.into()))
    }

    fn visit_u64<E: Error>(self, value: u64) -> Result<Schema, E> {
        Ok(Schema::Scalar(value.into()))
    }

    fn visit_f64<E: Error>(self, value: f64) -> Result<Schema, E> {
        // Integers beyond 64 bits arrive rounded. Keep the app's original schema.
        if value.abs() >= i64::MAX as f64 {
            return Err(E::custom("number is too large to rewrite"));
        }
        Ok(Schema::Scalar(value.into()))
    }

    fn visit_str<E: Error>(self, value: &str) -> Result<Schema, E> {
        Ok(Schema::Scalar(value.into()))
    }

    fn visit_unit<E: Error>(self) -> Result<Schema, E> {
        Ok(Schema::Scalar(Value::Null))
    }
}
