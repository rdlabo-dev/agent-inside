use serde_json::Value;

fn identifier(value: &Value) -> Option<&str> {
    value.as_str().filter(|s| {
        (1..=64).contains(&s.len())
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
    })
}

// Follow one local reference per segment, including the final field.
pub(super) fn resolve<'a>(root: &'a Value, schema: &'a Value) -> Option<&'a Value> {
    match schema["$ref"].as_str() {
        Some(reference) => root.pointer(reference.strip_prefix('#')?),
        None => Some(schema),
    }
}

pub(super) fn single_branch(schema: &Value) -> Option<&Value> {
    if let Some(union) = schema.get("anyOf").or_else(|| schema.get("oneOf")) {
        let mut candidates = union.as_array()?.iter().filter(|s| s["type"] != "null");
        let only = candidates.next()?;
        if candidates.next().is_some() {
            return None;
        }
        Some(only)
    } else {
        let [only] = schema["allOf"].as_array()?.as_slice() else {
            return None;
        };
        Some(only)
    }
}

// Descend through a nullable container only when there is a single
// non-null branch. Never infer which of several record types was meant.
fn answer_container<'a>(root: &'a Value, mut schema: &'a Value, part: &Value) -> Option<&'a Value> {
    for _ in 0..8 {
        let declared = match part.as_str() {
            Some(key) => schema["properties"].get(key),
            None => schema.get("items"),
        };
        if declared.is_some() {
            return Some(schema);
        }
        let branch = single_branch(schema)?;
        schema = resolve(root, branch)?;
    }
    None
}

// A validator may report arbitrary keys, including keys from transformed data.
// Only name fields declared in the schema offered for this request.
fn field<'a>(
    root: &'a Value,
    mut raw: &'a Value,
    issue: &Value,
    follow_unions: bool,
) -> Option<(String, &'a Value, Option<&'a Value>)> {
    let mut schema = resolve(root, root)?;
    let mut path = String::new();
    let parts = issue["path"].as_array()?;
    if !(1..=8).contains(&parts.len()) {
        return None;
    }
    for (i, part) in parts.iter().enumerate() {
        if follow_unions {
            schema = answer_container(root, schema, part)?;
        }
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
                    .then_some((path, child, None));
            };
            raw = value;
            schema = child;
        }
    }
    Some((path, schema, Some(raw)))
}

fn describe(
    issue: &Value,
    mut path: String,
    schema: &Value,
    raw: Option<&Value>,
) -> (String, &'static str) {
    // A type error can come from a validator after it transformed the input.
    // Compare the submitted JSON with the type the model was shown.
    let kind = schema["type"].as_str().unwrap_or_default();
    let matches = match kind {
        "string" => Some(raw.is_some_and(Value::is_string)),
        "integer" => Some(
            raw.and_then(Value::as_f64)
                .is_some_and(|n| n.fract() == 0.0),
        ),
        "number" => Some(raw.is_some_and(Value::is_number)),
        "boolean" => Some(raw.is_some_and(Value::is_boolean)),
        "object" => Some(raw.is_some_and(Value::is_object)),
        "array" => Some(raw.is_some_and(Value::is_array)),
        "null" => Some(raw.is_some_and(Value::is_null)),
        _ => None,
    };
    let date = issue["kind"] == "format" && schema["format"] == "date";
    if date {
        path.push_str(" (date)");
    } else if matches.is_some() {
        path.push_str(&format!(" ({kind})"));
    }
    let (problem, advice) = match issue["kind"].as_str() {
        _ if date => ("Invalid format", "Use the requested date format."),
        _ if raw.is_none() => (
            "Missing required field",
            "Use known details or ask the user. Do not guess.",
        ),
        Some("type") if matches == Some(false) => (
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
    (format!("{problem}: {path}."), advice)
}

pub(super) fn correction(issue: &Value) -> String {
    let Some(name) = identifier(&issue["name"]) else {
        return super::INVALID_CALL.into();
    };
    let prefix = format!("Invalid input for {name}.");
    // A tool retry can act on guessed values. Keep it on direct properties and
    // items. Branch details are reserved for tool-free answer repair.
    let Some((path, schema, value)) = field(&issue["schema"], &issue["args"], issue, false) else {
        return format!("{prefix} Check the offered arguments or ask for missing details.");
    };
    let (problem, advice) = describe(issue, path, schema, value);
    format!("{prefix} {problem} {advice}")
}

pub(super) fn answer_details(report: &Value) -> Option<String> {
    let raw = report["raw"]
        .as_str()
        .filter(|raw| raw.len() <= super::LIMIT)?;
    // A deep schema can exceed the runtime decoder's recursion limit.
    // Decode optional metadata separately so the generic retry still works.
    let schema = serde_json::from_str(report["schema"].as_str()?).ok()?;
    let raw = serde_json::from_str(raw).ok()?;
    let mut paths = Vec::new();
    let mut details = String::new();
    for issue in report["issues"].as_array()?.iter().take(3) {
        let Some((path, schema, value)) = field(&schema, &raw, issue, true) else {
            continue;
        };
        if paths.contains(&path) {
            continue;
        }
        paths.push(path.clone());
        details.push(' ');
        details.push_str(&describe(issue, path, schema, value).0);
    }
    (!details.is_empty()).then_some(details)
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
    fn explicit_fields_take_priority_over_alternative_requirements() {
        let report = json!({
            "name":"price","args":{"guests":"4","day":"Monday"},
            "kind":"type","path":["guests"],
            "schema":{"properties":{"guests":{"type":"integer"}},
                      "anyOf":[{"required":["day"]},{"required":["date"]}]}
        });
        assert!(correction(&report).contains("Wrong type: guests (integer)"));
    }

    #[test]
    fn only_tool_free_answers_follow_unambiguous_nullable_references() {
        let mut report = json!({
            "name":"price", "args":{"booking":{"guests":"privateValue"}},
            "path":["booking","guests"],"kind":"type",
            "schema":{"properties":{"booking":{"oneOf":[{"type":"null"},{"$ref":"#/$defs/party"}]}},
                "$defs":{"party":{"allOf":[{"properties":{"guests":{"type":"integer"}}}]}}}
        });
        let details = |report: &serde_json::Value| {
            super::answer_details(&json!({
                "schema":report["schema"].to_string(),
                "raw":report["args"].to_string(),
                "issues":[{"path":report["path"],"kind":report["kind"]}]
            }))
        };
        assert!(!correction(&report).contains("booking.guests"));
        assert!(
            details(&report)
                .unwrap()
                .contains("Wrong type: booking.guests (integer)")
        );
        report["schema"]["properties"]["booking"]["oneOf"][0] =
            json!({"properties":{"guests":{"type":"string"}}});
        assert_eq!(details(&report), None);
        report["schema"]["$defs"]["party"] = json!({"anyOf":[{"$ref":"#/$defs/party"}]});
        report["schema"]["properties"]["booking"]["oneOf"][0] = json!({"type":"null"});
        assert_eq!(details(&report), None);
    }

    #[test]
    fn answer_ignores_unknown_paths_duplicates_and_raw_values() {
        let report = json!({
            "raw":r#"{"privateKey":"privateValue","guests":"privateValue"}"#,
            "schema":json!({"properties":{"guests":{"type":"integer","description":"privateDescription"}}}).to_string(),
            "issues":[{"path":["privateKey"]},{"path":["guests"],"kind":"type"},{"path":["guests"]}]
        });
        let reply = super::answer_details(&report).unwrap();
        assert!(!reply.contains("private"));
        assert_eq!(reply.matches("guests").count(), 1);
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
