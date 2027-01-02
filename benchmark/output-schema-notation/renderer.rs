// Size probe only. Consume the same ordered normalized nodes as the JS renderer.
use serde_json::Value;

fn comment(n: &Value) -> String {
    n["doc"]
        .as_str()
        .map_or_else(String::new, |s| format!(" // {s}"))
}

fn key(n: &Value, mode: u8) -> String {
    let name = n["name"].as_str().unwrap();
    let plain = !name.is_empty()
        && name
            .bytes()
            .enumerate()
            .all(|(i, c)| c.is_ascii_alphabetic() || c == b'_' || (i > 0 && c.is_ascii_digit()));
    let mut key = if plain {
        name.to_string()
    } else {
        n["name"].to_string()
    };
    if mode >= b'C' && n["optional"] == true {
        key.push('?');
    }
    key
}

fn literal(n: &Value, pad: &str) -> String {
    let mut value = match n["type"].as_str().unwrap() {
        "object" => {
            let inner = format!("{pad}  ");
            let mut result = String::from("{");
            for c in n["children"].as_array().unwrap() {
                result.push_str(&format!(
                    "\n{inner}{}: {}{}",
                    key(c, b'D'),
                    literal(c, &inner),
                    comment(c)
                ));
            }
            if result.len() > 1 {
                result.push_str(&format!("\n{pad}"));
            }
            result.push('}');
            result
        }
        "array" => {
            let child = &n["children"][0];
            let item = literal(child, pad);
            if child["nullable"] == true {
                format!("({item})[]")
            } else {
                format!("{item}[]")
            }
        }
        t => t.to_string(),
    };
    if n["nullable"] == true {
        value.push_str(" | null");
    }
    value
}

fn paths<const MODE: u8>(mut n: &Value, mut path: String, lines: &mut Vec<String>) {
    let doc = comment(n);
    while n["type"] == "array" {
        if MODE != b'A' {
            path.push_str("[]");
        }
        if MODE == b'E' && n["nullable"] == true {
            path.push_str(" | null");
        }
        n = &n["children"][0];
    }
    let children = n["children"].as_array().unwrap();
    if children.is_empty() || !doc.is_empty() || MODE == b'E' && n["nullable"] == true {
        let mut line = path.clone();
        if MODE == b'E' {
            line.push_str(": ");
            line.push_str(if children.is_empty() && n["type"] == "object" {
                "{}"
            } else {
                n["type"].as_str().unwrap()
            });
            if n["nullable"] == true {
                line.push_str(" | null");
            }
        }
        lines.push(line + &doc);
    }
    if !path.is_empty() {
        path.push('.');
    }
    for c in children {
        paths::<MODE>(c, path.clone() + &key(c, MODE), lines);
    }
}

pub fn render<const MODE: u8>(text: &str) -> String {
    let root: Value = serde_json::from_str(text).unwrap();
    if MODE == b'D' {
        return literal(&root, "") + &comment(&root);
    }
    let mut lines = Vec::new();
    let bare = root["type"] == "object"
        && !root["children"].as_array().unwrap().is_empty()
        && root["nullable"] == false
        && root["doc"].is_null();
    paths::<MODE>(
        &root,
        if bare { String::new() } else { "$".into() },
        &mut lines,
    );
    lines.join("\n")
}
