use super::types::Tool;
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
        entries.push(json!({"name":tool.name,"description":description}));
    }
    Some(Value::Array(entries).to_string())
}
