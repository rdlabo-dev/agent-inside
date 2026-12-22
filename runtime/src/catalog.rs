use super::types::Tool;
use serde_json::{Value, json};
use std::collections::HashSet;

pub(super) const PREFIX: &str = "preview_";

pub(super) fn catalog(input: &str, direct: bool) -> Option<String> {
    let tools: Vec<Tool> = serde_json::from_str(input).ok()?;
    let mut names = HashSet::new();
    let mut entries = Vec::new();
    for tool in &tools {
        if !names.insert(tool.name.as_str()) {
            return None;
        }
        if direct {
            entries.push(json!({"name":tool.name,"source":tool.name}));
            continue;
        }
        let description = match tool.estimate {
            Some(_) => format!(
                "Request approval only for a change the user specified. Never use this to look up values or guess a missing one: {}",
                tool.description.as_ref().unwrap_or(&tool.name)
            ),
            None => tool.description.clone().unwrap_or_default(),
        };
        entries.push(json!({"name":tool.name,"source":tool.name,"description":description}));
    }
    for tool in &tools {
        if tool.estimate != Some(true) {
            continue;
        }
        let alias = format!("{PREFIX}{}", tool.name);
        if names.contains(alias.as_str()) {
            return None;
        }
        if direct {
            entries.push(json!({"name":alias,"source":tool.name}));
            continue;
        }
        let description = format!(
            "Estimate only. Cannot request approval or make changes: {}",
            tool.description.as_ref().unwrap_or(&tool.name)
        );
        entries.push(json!({"name":alias,"source":tool.name,"description":description,
            "outputSchema":{"type":"object","required":["summary","changes"],"properties":{"warnings":{"type":"array","items":{"type":"string"}}}}}));
    }
    Some(Value::Array(entries).to_string())
}

// Host supplies only currently authorized reads and unchanged, supplied field names.
// Never copy schema examples, defaults or records into review.
pub(super) fn review_context(input: &str) -> String {
    let Ok(data) = serde_json::from_str::<Value>(input) else {
        return String::new();
    };
    let mut extra = String::new();
    if let Some(fields) = data["fields"].as_array() {
        let mut parameters = serde_json::Map::new();
        for field in fields.iter().filter_map(Value::as_str) {
            let description = &data["input"]["properties"][field]["description"];
            if description.is_string() {
                parameters.insert(field.to_owned(), description.clone());
            }
        }
        if !parameters.is_empty() {
            extra = format!("\nParameters: {}", Value::Object(parameters));
        }
    }
    if extra.len() > 4096 {
        extra.clear();
    }
    if let Some(reads) = data["reads"].as_array().filter(|r| r.len() > 1) {
        let keys = |schema: &Value| {
            schema["properties"]
                .as_object()
                .map(|p| json!(p.keys().collect::<Vec<_>>()))
                .unwrap_or_else(|| schema["type"].clone())
        };
        let mut signatures = Vec::new();
        for read in reads {
            let output = &read[2];
            let shape = if output["type"] == "array" {
                // Pydantic emits an item reference for lists of named records.
                let item = &output["items"];
                let record = item["$ref"]
                    .as_str()
                    .and_then(|reference| reference.strip_prefix("#/$defs/"))
                    .and_then(|name| output["$defs"].get(name))
                    .unwrap_or(item);
                json!([keys(record)])
            } else {
                keys(output)
            };
            signatures.push(json!([read[0], keys(&read[1]), shape]));
        }
        let summary = format!("\nReads [name,input,output]: {}", Value::Array(signatures));
        // Include descriptions as a set, without displacing the schema summary.
        if reads.iter().all(|read| read[3].is_string()) {
            let sources: Vec<_> = reads.iter().map(|r| (&r[0], &r[3])).collect();
            let descriptions = format!("\nAvailable sources: {}", json!(sources));
            if extra.len() + descriptions.len() + summary.len() <= 4096 {
                extra.push_str(&descriptions);
            }
        }
        if extra.len() + summary.len() <= 4096 {
            extra.push_str(&summary);
        }
    }
    extra
}
