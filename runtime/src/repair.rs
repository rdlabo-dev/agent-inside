use serde_json::Value;

fn identifier(value: &Value) -> Option<&str> {
    value.as_str().filter(|s| {
        (1..=64).contains(&s.len())
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
    })
}

// Follow one local reference per segment, including the final field.
fn resolve<'a>(root: &'a Value, schema: &'a Value) -> Option<&'a Value> {
    match schema["$ref"].as_str() {
        Some(reference) => root.pointer(reference.strip_prefix('#')?),
        None => Some(schema),
    }
}

// A validator may report arbitrary keys, including keys from transformed data.
// Only name fields declared in the schema offered for this request.
fn field(issue: &Value) -> Option<(String, &Value, bool)> {
    let root = &issue["schema"];
    let mut schema = resolve(root, root)?;
    let mut raw = &issue["args"];
    let mut path = String::new();
    let parts = issue["path"].as_array()?;
    if !(1..=8).contains(&parts.len()) {
        return None;
    }
    for (i, part) in parts.iter().enumerate() {
        if let Some(index) = part.as_u64() {
            let index = usize::try_from(index).ok()?;
            raw = raw.as_array()?.get(index)?;
            schema = resolve(root, schema.get("items")?)?;
            path.push_str(&format!("[{index}]"));
        } else {
            let key = identifier(part)?;
            if !path.is_empty() {
                path.push('.');
            }
            path.push_str(key);
            let child = resolve(root, schema["properties"].get(key)?)?;
            let Some(value) = raw.as_object()?.get(key) else {
                return (i + 1 == parts.len() && schema["required"].as_array()?.contains(part))
                    .then_some((path, child, true));
            };
            raw = value;
            schema = child;
        }
    }
    Some((path, schema, false))
}

pub(super) fn correction(issue: &Value) -> String {
    let Some(name) = identifier(&issue["name"]) else {
        return super::INVALID_CALL.into();
    };
    let prefix = format!("Invalid input for {name}.");
    let Some((mut path, schema, missing)) = field(issue) else {
        return format!("{prefix} Check the offered arguments or ask for missing details.");
    };
    if let Some(
        kind @ ("string" | "integer" | "number" | "boolean" | "object" | "array" | "null"),
    ) = schema["type"].as_str()
    {
        path.push_str(&format!(" ({kind})"));
    }
    let (problem, advice) = match issue["kind"].as_str() {
        _ if missing => (
            "Missing required field",
            "Use known details or ask the user. Do not guess.",
        ),
        Some("type") => (
            "Wrong type",
            "Correct the type without changing the requested value.",
        ),
        Some("choice") => (
            "Invalid choice",
            "Use a supported choice only if requested. Otherwise ask.",
        ),
        Some("range") => (
            "Outside allowed range",
            "Check the constraint. Ask before changing the value.",
        ),
        _ => (
            "Invalid field",
            "Check the constraints or ask for clarification.",
        ),
    };
    format!("{prefix} {problem}: {path}. {advice}")
}

#[cfg(test)]
mod tests {
    use super::correction;
    use serde_json::json;

    #[test]
    fn reused_field_keeps_its_type_when_missing_or_invalid() {
        let mut issue = json!({
            "name":"tables","path":["guests"],"args":{},"kind":"type",
            "schema":{"required":["guests"],"properties":{"guests":{"$ref":"#/$defs/count"}},
                      "$defs":{"count":{"type":"integer"}}}
        });
        assert!(correction(&issue).contains("Missing required field: guests (integer)"));
        issue["args"] = json!({"guests":"four"});
        assert!(correction(&issue).contains("Wrong type: guests (integer)"));
    }

    #[test]
    fn diagnostic_only_names_declared_fields_and_known_types() {
        let mut issue = json!({
            "name":"lookup", "kind":"privateCode", "message":"privateMessage",
            "path":["privateKey"], "args":{"privateKey":"privateValue","day":null},
            "schema":{"required":["day"],"properties":{"day":{"type":"privateType","description":"privateDescription"}}}
        });
        let generic = correction(&issue);
        assert!(generic.contains("lookup") && !generic.contains("private"));
        issue["path"] = json!(["day"]);
        let detail = correction(&issue);
        assert!(detail.contains("Invalid field: day.") && !detail.contains("private"));
        issue["path"] = json!(vec!["day"; 9]);
        assert_eq!(correction(&issue), generic);
        issue["name"] = json!("lookup\nprivate");
        assert_eq!(correction(&issue), super::super::INVALID_CALL);
    }
}
