use super::model_json;
use super::types::{Schema, SchemaVisitor, Tool};
use serde::de::{Deserialize, Deserializer, Error, MapAccess, SeqAccess, Visitor};
use serde::ser::{Serialize, Serializer};
use serde_json::{Value, json};
use std::collections::HashSet;

const DEFAULT_DIALECT: &str = "https://json-schema.org/draft/2020-12/schema";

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

/// Remove annotations only. The same values must validate before and after.
pub(super) fn compact(schema: &str, name: Option<&str>) -> String {
    // Rewriting must not round a number or merge repeated fields.
    if !model_json::valid(schema, false) {
        return schema.to_owned();
    }
    let Ok(mut node) = serde_json::from_str::<Schema>(schema) else {
        return schema.to_owned();
    };
    // 2020-12 is the default dialect. Other declarations change how keywords apply.
    if let Schema::Object(fields) = &mut node {
        fields.retain(|(key, value)| {
            !(key == "$schema"
                && matches!(value, Schema::Scalar(value) if value == DEFAULT_DIALECT))
        });
    }
    strip(&mut node, name);
    serde_json::to_string(&node).unwrap_or_else(|_| schema.to_owned())
}

// Generated titles only restate the key, such as "Guest Count" for guest_count.
fn repeats(title: &str, name: &str) -> bool {
    let letters = |text: &str| {
        text.chars()
            .filter(|c| !matches!(c, ' ' | '_' | '-'))
            .flat_map(char::to_lowercase)
            .collect::<String>()
    };
    letters(title) == letters(name)
}

fn strip(schema: &mut Schema, name: Option<&str>) {
    let Schema::Object(fields) = schema else {
        return;
    };
    if let Some(name) = name {
        fields.retain(|(key, value)| {
            !(key == "title"
                && matches!(value, Schema::Scalar(Value::String(title)) if repeats(title, name)))
        });
    }
    // Visit schema positions only. Constants, defaults and examples are app data.
    for (key, value) in fields {
        match (key.as_str(), value) {
            (
                "properties" | "patternProperties" | "$defs" | "definitions" | "dependentSchemas",
                Schema::Object(entries),
            ) => {
                for (name, entry) in entries {
                    strip(entry, Some(name));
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
                        strip(entry, None);
                    }
                }
                entry => strip(entry, None),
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
