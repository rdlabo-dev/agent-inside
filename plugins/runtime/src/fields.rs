//! Find one requested column across all fresh tool schemas before looking
//! at any row values. Work directly on the host's JSON objects in both SDKs.
use crate::{
    calculator,
    types::{Column, Json, Measurement},
};
use alloc::{string::String, vec::Vec};

// A reference or a nullable wrapper may also carry annotations. Reject an
// additional structural keyword so it cannot hide a competing measurement.
fn wrapper(node: &impl Json) -> Option<()> {
    let mut found = false;
    for key in node.keys()? {
        if ![
            "$schema",
            "$defs",
            "definitions",
            "$comment",
            "title",
            "description",
            "default",
            "examples",
            "deprecated",
            "readOnly",
            "writeOnly",
        ]
        .contains(&key.as_str())
        {
            if found {
                return None;
            }
            found = true;
        }
    }
    Some(())
}

// Accept local JSON pointers. Unknown references and ambiguous unions
// fail the complete lookup, including when they occur on a sibling.
fn resolve<T: Json>(root: &T, pointer: &str) -> Option<T> {
    let mut node = root.clone();
    let mut path = pointer.strip_prefix("#/")?;
    loop {
        let segment = crate::unit::split_first(path, "/");
        let key = segment.map_or(path, |s| s.0);
        let mut decoded = String::new();
        let mut chars = key.chars();
        while let Some(c) = chars.next() {
            decoded.push(if c == '~' {
                match chars.next()? {
                    '0' => '~',
                    '1' => '/',
                    _ => return None,
                }
            } else {
                c
            });
        }
        node = if node.length().is_some() {
            // Resolve array segments the same way in JavaScript and Python.
            if decoded.starts_with('+') || decoded.len() > 1 && decoded.starts_with('0') {
                return None;
            }
            node.index(decoded.parse().ok()?)?
        } else {
            node.field(&decoded)?
        };
        match segment {
            Some((_, tail)) => path = tail,
            None => break,
        }
    }
    Some(node)
}

// A single non-null option is meaningful without inspecting the recorded
// value. JSON Schema permits nullable type arrays as well as unions.
fn single<T: Json>(array: T, keyword: &str) -> Option<T> {
    let mut only = None;
    for i in 0..array.length()? {
        let item = array.index(i)?;
        let kind = if keyword == "type" {
            Some(item.text()?)
        } else {
            item.field("type").and_then(|v| v.text())
        };
        if keyword != "allOf" && kind.as_deref() == Some("null") {
            continue;
        }
        if only.is_some() {
            return None;
        }
        only = Some(item);
    }
    only
}

// Keep the nearest description along the whole path, including intermediate
// references to nullable definitions and descriptions on the non-null branch.
fn declared<T: Json>(root: &T, mut node: T) -> Option<(T, String, Option<String>)> {
    let mut description = None;
    let mut union = false;
    let mut reference = false;
    loop {
        if description.is_none() {
            description = node.field("description").and_then(|v| v.text());
        }
        if let Some(pointer) = node.field("$ref") {
            if reference {
                return None;
            }
            wrapper(&node)?;
            node = resolve(root, &pointer.text()?)?;
            reference = true;
            continue;
        }
        if let Some((key, branches)) = ["anyOf", "oneOf", "allOf"]
            .iter()
            .find_map(|key| Some((*key, node.field(key)?)))
        {
            if union {
                return None;
            }
            wrapper(&node)?;
            node = single(branches, key)?;
            reference = false;
            union = true;
            continue;
        }
        // An unconstrained result can be another source for the same
        // quantity. Its values cannot prove the first source unique.
        let kind = node.field("type")?;
        let kind = if kind.length().is_some() {
            single(kind, "type")?.text()?
        } else {
            kind.text()?
        };
        return Some((node, kind, description));
    }
}

// Inspect a record or an array of records. Only a root object can
// contain named lists. A nested list cannot extend the search any further.
fn scan<T: Json>(
    question: &str,
    tool: &str,
    root: &T,
    schema: T,
    list: bool,
    array: Option<String>,
    selected: &mut Option<Column>,
) -> Option<()> {
    let record = if list {
        let (item, kind, _) = declared(root, schema.field("items")?)?;
        if kind != "object" {
            return Some(());
        }
        item
    } else {
        schema
    };
    let properties = record.field("properties")?;
    let keys = properties.keys()?;
    let width = keys.len();
    for field in keys {
        let (node, kind, description) = declared(root, properties.field(&field)?)?;
        if !list && kind == "array" {
            scan(question, tool, root, node, true, Some(field), selected)?;
            continue;
        }
        let Some(description) = description else {
            continue;
        };
        if (kind != "integer" && kind != "number")
            || field.trim().is_empty()
            || description.trim().is_empty()
            || !calculator::matches_field(question, &field, &description)
        {
            continue;
        }
        if selected.is_some() {
            return None;
        }
        *selected = Some(Column {
            tool: String::from(tool),
            field,
            description,
            width,
            integer: kind == "integer",
            list,
            array: array.clone(),
        });
    }
    Some(())
}

fn select<T: Json>(question: &str, reads: &T) -> Option<Column> {
    let mut selected = None;
    let mut seen = Vec::new();
    for i in 0..reads.length()? {
        let entry = reads.index(i)?;
        let tool = entry.index(0)?.text()?;
        if seen.contains(&tool) {
            continue;
        }
        let root = entry.index(1)?;
        let (schema, kind, _) = declared(&root, root.clone())?;
        if kind == "object" || kind == "array" {
            scan(
                question,
                &tool,
                &root,
                schema,
                kind == "array",
                None,
                &mut selected,
            )?;
        }
        seen.push(tool);
    }
    selected
}

impl Column {
    fn value(&self, row: &impl Json) -> Option<String> {
        if row.width()? > self.width {
            return None;
        }
        let token = row.field(&self.field)?.number()?;
        let value = crate::decimal::canonical(&token)?;
        if self.integer && value.as_bytes().contains(&b'.') {
            return None;
        }
        Some(value)
    }
}

// Keep all rows in the original order. A partial result could turn the
// answer to an "each" request into a statement about the wrong records.
pub fn annotate<T: Json>(
    question: &str,
    reads: &T,
    dimensions: Option<&[String]>,
    mut add: impl FnMut(usize, &Column, &[String]),
) -> Option<()> {
    let column = select(question, reads)?;
    if let Some(allowed) = dimensions {
        let dimension = crate::dimension(&column.description)?;
        if !allowed.iter().any(|item| item == dimension) {
            return None;
        }
    }
    let mut values = Vec::new();
    let mut groups = Vec::new();
    for i in 0..reads.length()? {
        let entry = reads.index(i)?;
        if entry.index(0)?.text()? != column.tool {
            continue;
        }
        let result = entry.index(2)?;
        let start = values.len();
        if column.list {
            let list = match &column.array {
                Some(key) => result.field(key)?,
                None => result,
            };
            for n in 0..list.length()? {
                values.push(column.value(&list.index(n)?)?);
            }
        } else {
            values.push(column.value(&result)?);
        }
        if start == values.len() {
            return None;
        }
        groups.push((i, start..values.len()));
    }
    if question.trim().is_empty() || values.is_empty() {
        return None;
    }
    let input = Measurement {
        question,
        field: &column.field,
        description: &column.description,
        values: &values,
    };
    let facts = calculator::calculate(&input).filter(|facts| {
        facts.len() == values.len() && facts.iter().all(|s| !s.trim().is_empty())
    })?;
    for (index, range) in groups {
        add(index, &column, &facts[range]);
    }
    Some(())
}
