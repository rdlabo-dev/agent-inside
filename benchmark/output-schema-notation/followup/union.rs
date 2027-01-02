// Input properties are ordered [name,schema] pairs. This probe targets the pinned inventory.
use serde_json::Value;

fn literal(n: &Value, defs: &Value) -> String {
    let join = |v: &Value| {
        v.as_array()
            .unwrap()
            .iter()
            .map(|x| literal(x, defs))
            .collect::<Vec<_>>()
            .join(" | ")
    };
    let mut result = if let Some(reference) = n["$ref"].as_str() {
        literal(&defs[reference.rsplit('/').next().unwrap()], defs)
    } else if n["anyOf"].is_array() {
        format!("({})", join(&n["anyOf"]))
    } else if n["contentSchema"].is_object() {
        format!(
            "string /* JSON */ & Encoded<{}>",
            literal(&n["contentSchema"], defs)
        )
    } else if n.get("const").is_some() {
        n["const"].to_string()
    } else if let Some(items) = n["enum"].as_array() {
        items
            .iter()
            .map(Value::to_string)
            .collect::<Vec<_>>()
            .join(" | ")
    } else if let Some(items) = n["prefixItems"].as_array() {
        format!(
            "[{}]",
            items
                .iter()
                .map(|x| literal(x, defs))
                .collect::<Vec<_>>()
                .join(", ")
        )
    } else if let Some(fields) = n["properties"].as_array() {
        let entries = fields
            .iter()
            .map(|x| {
                let marker = if n["required"]
                    .as_array()
                    .is_some_and(|keys| keys.contains(&x[0]))
                {
                    ""
                } else {
                    "?"
                };
                format!("{}{marker}: {}", x[0], literal(&x[1], defs))
            })
            .collect::<Vec<_>>();
        format!("{{{}}}", entries.join(", "))
    } else if n["type"] == "object" {
        let t = literal(&n["additionalProperties"], defs);
        if n["propertyNames"].is_object() {
            format!(
                "Partial<Record<{}, {t}>>",
                literal(&n["propertyNames"], defs)
            )
        } else {
            format!("Record<string, {t}>")
        }
    } else if n["type"] == "array" {
        format!("Array<{}>", literal(&n["items"], defs))
    } else {
        n["type"].as_str().unwrap_or("unknown").to_owned()
    };
    if let Some(v) = n.get("default") {
        result.push_str(&format!(" /* default {v} */"));
    }
    for k in ["format", "description"] {
        if let Some(v) = n[k].as_str() {
            result.push_str(&format!(" /* {} */", v.replace("*/", "* /")));
        }
    }
    result
}

pub fn render<const MODE: u8>(text: &str) -> String {
    let root: Value = serde_json::from_str(text).unwrap();
    let branches = &root["anyOf"];
    let defs = &root["$defs"];
    format!(
        "type Result = {} | {}",
        literal(&branches[0], defs),
        literal(&branches[1], defs)
    )
}
