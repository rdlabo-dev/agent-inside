use crate::json::object;
use crate::types::{JsonText, Tool};
use serde_json::{Value, json};
use std::collections::HashSet;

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
        entries.push(object!({ "name": tool.name.as_str(), "description": description }));
    }
    Some(Value::Array(entries).encoded())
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
    let Some(Value::Array(union)) = fields.get("anyOf") else {
        return false;
    };
    let branches = [
        json!({"type":"string"}),
        json!({"type":"number"}),
        json!({"type":"boolean"}),
        json!({"type":"null"}),
        json!({"type":"array","items":{"$ref":"#"}}),
        json!({"type":"object","propertyNames":{"type":"string"},"additionalProperties":{"$ref":"#"}}),
    ];
    fields.len() == 1
        && union.len() == branches.len()
        && branches.iter().all(|branch| union.contains(branch))
}
