use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashSet;

pub(super) const PREFIX: &str = "preview_";

#[derive(Deserialize)]
struct Tool {
    name: String,
    description: Option<String>,
    // Absent for a read. An action may opt into a separate chat estimate.
    estimate: Option<bool>,
}

pub(super) fn catalog(input: &str) -> Option<String> {
    let tools: Vec<Tool> = serde_json::from_str(input).ok()?;
    let mut names = HashSet::new();
    let mut entries = Vec::new();
    for tool in &tools {
        if !names.insert(tool.name.as_str()) {
            return None;
        }
        let description = match tool.estimate {
            Some(_) => format!(
                "Request a change requiring approval: {}",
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
        let description = format!(
            "Estimate only, without changing anything: {}",
            tool.description.as_ref().unwrap_or(&tool.name)
        );
        entries.push(json!({"name":alias,"source":tool.name,"description":description,
            "outputSchema":{"type":"object","required":["summary","changes"],"properties":{"warnings":{"type":"array","items":{"type":"string"}}}}}));
    }
    Some(Value::Array(entries).to_string())
}
