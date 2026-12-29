use crate::types::{CatalogEntry, Tool};
use serde_json::{Value, json};

pub(super) fn catalog(input: &str) -> Option<String> {
    let tools: Vec<Tool> = serde_json::from_str(input).ok()?;
    // Sort only the names. The model sees tools in registration order.
    let mut names: Vec<_> = tools.iter().map(|tool| tool.name.clone()).collect();
    names.sort_unstable();
    if names.windows(2).any(|pair| pair[0] == pair[1]) {
        return None;
    }
    drop(names);
    let mut entries = Vec::with_capacity(tools.len());
    for tool in tools {
        let description = match tool.action {
            true => format!(
                "Only propose a change the user explicitly requested. Never use this to look up values or guess a missing one: {}",
                tool.description.as_ref().unwrap_or(&tool.name)
            ),
            false => tool.description.unwrap_or_default(),
        };
        entries.push(CatalogEntry {
            description,
            name: tool.name,
        });
    }
    serde_json::to_string(&entries).ok()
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserve_registration_order_and_reject_repeated_names() {
        let tools = r#"[{"name":"z","description":"Last"},{"name":"a"}]"#;
        assert_eq!(
            catalog(tools).as_deref(),
            Some(r#"[{"description":"Last","name":"z"},{"description":"","name":"a"}]"#)
        );
        let duplicate = r#"[{"name":"z"},{"name":"a"},{"name":"\u007a","action":true}]"#;
        assert!(catalog(duplicate).is_none());
    }
}
