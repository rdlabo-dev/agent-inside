//! Optional, model-only calculations over one complete set of authorized reads.
use crate::{
    LIMIT, REQUEST_LIMIT, Turn, call_name, decimal, plugin_id,
    repair::{resolve, single_branch},
    types::{Phase, ReadColumn},
};
use serde_json::{Value, json};
use std::collections::BTreeMap;

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
impl Turn {
    pub fn valid_read_plugins(ids: &str) -> bool {
        if ids.len() > REQUEST_LIMIT {
            return false;
        }
        let Ok(ids) = serde_json::from_str::<Vec<String>>(ids) else {
            return false;
        };
        let mut seen = std::collections::BTreeSet::new();
        ids.into_iter()
            .all(|id| id.len() <= LIMIT && plugin_id::valid(&id) && seen.insert(id))
    }

    // Recheck what is offered now, even on retries. Expose only metadata
    // until all calculators have identified the requested column.
    pub fn read_fields(&self, schemas: &str, count: usize) -> Option<String> {
        if schemas.len() > REQUEST_LIMIT || count == 0 || self.history.is_empty() {
            return None;
        }
        let current: BTreeMap<String, String> = serde_json::from_str(schemas).ok()?;
        let columns = self.columns(Some(&current))?;
        // Bound the field-by-plugin matrix before entering user callbacks.
        if columns.is_empty() || columns.len().checked_mul(count)? > REQUEST_LIMIT / 6 {
            return None;
        }
        let fields: Vec<_> = columns.iter().map(|c| (&c.field, &c.description)).collect();
        Some(json!({"fields":fields,"reads":self.history.len()}).to_string())
    }

    // Never resolve ambiguity by registration order or by trying values.
    pub fn read_measurement(&self, selections: &str) -> Option<String> {
        if selections.len() > REQUEST_LIMIT {
            return None;
        }
        let selections: Vec<Vec<bool>> = serde_json::from_str(selections).ok()?;
        let columns = self.columns(None)?;
        let mut selected = None;
        let mut plugins = Vec::new();
        for (i, matches) in selections.iter().enumerate() {
            if matches.len() != columns.len() {
                return None;
            }
            let Some(index) = matches.iter().position(|m| *m) else {
                continue;
            };
            if matches[index + 1..].contains(&true)
                || selected.replace(index).is_some_and(|other| other != index)
            {
                return None;
            }
            plugins.push(i);
        }
        let index = selected?;
        let column = &columns[index];
        let mut values = Vec::new();
        for entry in &self.history {
            if call_name(&entry["call"])? != column.tool {
                continue;
            }
            for row in column.rows(&entry["result"])? {
                let row = row.as_object()?;
                if row.len() > column.width {
                    return None;
                }
                let value = decimal::canonical(&row.get(&column.field)?.as_number()?.to_string())?;
                if column.integer && value.contains('.') {
                    return None;
                }
                values.push(value);
            }
        }
        if values.is_empty() {
            return None;
        }
        Some(
            json!({"column":index,"plugins":plugins,"field":column.field,
            "description":column.description,"values":values})
            .to_string(),
        )
    }

    // Validate one bounded string before it can spend a different plugin's
    // budget. Include JSON escaping, quotes and the following separator.
    pub fn read_fact_size(fact: &str) -> usize {
        if !valid_fact(fact) {
            return 0;
        }
        serde_json::to_string(fact).map_or(0, |encoded| encoded.len() + 1)
    }

    // Pair facts with the original rows. Never modify the authoritative
    // record, earlier exchanges, or reads from other tools.
    pub fn read_facts(&self, replies: &str) -> Option<String> {
        if replies.len() > REQUEST_LIMIT {
            return None;
        }
        let (index, replies): (usize, Vec<(String, Vec<String>)>) =
            serde_json::from_str(replies).ok()?;
        let columns = self.columns(None)?;
        let column = columns.get(index)?;
        // A faulty calculator cannot invalidate another complete reply.
        // Never decide between two valid answers by registration order.
        let mut valid = replies.iter().filter(|(id, facts)| {
            plugin_id::valid(id) && !facts.is_empty() && facts.iter().all(|s| valid_fact(s))
        });
        let (plugin, facts) = valid.next()?;
        if valid.next().is_some() {
            return None;
        }
        let mut facts = facts.as_slice();
        let mut results = Vec::new();
        let mut remaining = REQUEST_LIMIT;
        for entry in &self.history {
            if call_name(&entry["call"])? != column.tool {
                results.push(None);
                continue;
            }
            let result = &entry["result"];
            let (chunk, rest) = facts.split_at_checked(column.rows(result)?.len())?;
            facts = rest;
            let mut note =
                json!({"plugin":plugin, "field":column.field, "description":column.description});
            if let Some(key) = &column.array {
                note["array"] = json!(key);
            }
            if column.list {
                note["facts"] = json!(chunk);
            } else {
                note["fact"] = json!(chunk[0]);
            }
            let text = format!("{result}\n{}", json!({"calculation":note}));
            remaining = remaining.checked_sub(text.len())?;
            results.push(Some(text));
        }
        if !facts.is_empty() {
            return None;
        }
        serde_json::to_string(&results).ok()
    }
}

fn valid_fact(fact: &str) -> bool {
    fact.len() <= LIMIT && !fact.trim().is_empty()
}

// Resolving a reference or a union must not hide another field declaration.
// Keep annotations and definition tables, but require a single structural key.
fn wrapper(schema: &Value) -> Option<&Value> {
    let structural = schema.as_object()?.keys().filter(|key| {
        !matches!(
            key.as_str(),
            "$schema"
                | "$defs"
                | "definitions"
                | "$comment"
                | "title"
                | "description"
                | "default"
                | "examples"
                | "deprecated"
                | "readOnly"
                | "writeOnly"
        )
    });
    (structural.count() == 1).then_some(schema)
}

// A nullable quantity can still compete with another column. Never choose
// a branch based on the recorded value (including when it is null).
fn declared<'a>(root: &'a Value, field: &'a Value) -> Option<&'a Value> {
    let dereference = |s: &'a Value| {
        if s.get("$ref").is_some() {
            resolve(root, wrapper(s)?)
        } else {
            Some(s)
        }
    };
    let mut schema = dereference(field)?;
    // One nullable wrapper and a local reference are enough for the SDK
    // schemas. Abstain on deeper or ambiguous unions, even in a sibling.
    let composed = |s: &Value| {
        ["anyOf", "oneOf", "allOf"]
            .iter()
            .any(|key| s.get(key).is_some())
    };
    if composed(schema) {
        schema = dereference(single_branch(wrapper(schema)?)?)?;
    }
    if composed(schema)
        || schema.get("$ref").is_some()
        || (schema["type"].is_array() && kind(schema).is_none())
    {
        return None;
    }
    Some(schema)
}

fn kind(schema: &Value) -> Option<&str> {
    match &schema["type"] {
        Value::Array(types) => {
            let mut types = types.iter().filter(|t| **t != "null");
            let first = types.next()?.as_str()?;
            types.next().is_none().then_some(first)
        }
        v => v.as_str(),
    }
}

impl ReadColumn<'_> {
    fn rows<'a>(&self, result: &'a Value) -> Option<&'a [Value]> {
        if !self.list {
            return Some(std::slice::from_ref(result));
        }
        let rows = match &self.array {
            Some(key) => result.get(key)?,
            None => result,
        }
        .as_array()?;
        (!rows.is_empty()).then_some(rows)
    }
}

impl Turn {
    // Only records and a single list of records per path. No recursive
    // search, joins, value-based choice, or access to saved reads.
    fn columns(&self, current: Option<&BTreeMap<String, String>>) -> Option<Vec<ReadColumn<'_>>> {
        if !matches!(self.phase, Phase::Generate | Phase::AnswerOnly)
            || self.has_actions()
            || self.has_files
            || self.guidance.ephemeral.is_some()
            || self.structured
            || self.incomplete_reads
        {
            return None;
        }
        let mut columns = Vec::new();
        let mut remaining = REQUEST_LIMIT;
        for (tool, original) in &self.read_outputs {
            let root: Value = serde_json::from_str(original.as_ref()?).ok()?;
            if let Some(schemas) = current
                && root != serde_json::from_str::<Value>(schemas.get(tool)?).ok()?
            {
                return None;
            }
            let schema = declared(&root, &root)?;
            let mut add = |schema: &Value, array: Option<&str>| -> Option<()> {
                let list = kind(schema) == Some("array");
                let item = if list {
                    declared(&root, &schema["items"])?
                } else {
                    schema
                };
                if kind(item) != Some("object") {
                    return Some(());
                }
                let Some(fields) = item["properties"].as_object() else {
                    return Some(());
                };
                for (field, property) in fields {
                    let declared = declared(&root, property)?;
                    let Some(kind @ ("integer" | "number")) = kind(declared) else {
                        continue;
                    };
                    let Some(description) = property["description"]
                        .as_str()
                        .or_else(|| declared["description"].as_str())
                    else {
                        continue;
                    };
                    if field.trim().is_empty() || description.trim().is_empty() {
                        continue;
                    }
                    remaining = remaining
                        .checked_sub(field.len() + description.len() + array.map_or(0, str::len))?;
                    columns.push(ReadColumn {
                        tool,
                        field: field.clone(),
                        description: description.to_owned(),
                        integer: kind == "integer",
                        array: array.map(str::to_owned),
                        list,
                        width: fields.len(),
                    });
                }
                Some(())
            };
            add(schema, None)?;
            if kind(schema) == Some("object")
                && let Some(fields) = schema["properties"].as_object()
            {
                for (key, field) in fields {
                    let field = declared(&root, field)?;
                    if kind(field) == Some("array") {
                        add(field, Some(key))?;
                    }
                }
            }
        }
        Some(columns)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const CENTS: &str = r#"{"type":"object","properties":{"cost":{"type":"integer","description":"Price in cents"}}}"#;

    fn read(options: Value, result: Value, verified: bool) -> Turn {
        let mut turn = Turn::new();
        turn.advance(options);
        let call = json!({"name":"price","args":{}});
        assert_eq!(turn.advance(json!({"calls":[call]}))["read"], call);
        turn.advance(json!({"readOK":verified,"result":result,"outputSchema":CENTS}));
        turn
    }

    fn snapshot(turn: &Turn, current: &str) -> Option<String> {
        turn.read_fields(&json!({"price":current}).to_string(), 1)?;
        turn.read_measurement("[[true]]")
    }

    #[test]
    fn require_the_same_visible_definition_and_exact_result() {
        let turn = read(Value::Null, json!({"cost":20}), true);
        let reading = snapshot(&turn, CENTS).unwrap();
        let data: Value = serde_json::from_str(&reading).unwrap();
        assert_eq!(
            data,
            json!({"column":0,"plugins":[0],"field":"cost","description":"Price in cents","values":["20"]})
        );
        for other in ["", "{}", &CENTS.replace("cents", "dollars")] {
            assert_eq!(snapshot(&turn, other), None);
        }
        for result in [
            json!({"cost":"20"}),
            json!({"cost":1.25}),
            json!({"cost":20,"invoice":4}),
            json!({"total":20}),
            json!({"cost":9007199254740992_u64}),
        ] {
            assert_eq!(snapshot(&read(Value::Null, result, true), CENTS), None);
        }
        assert_eq!(
            snapshot(&read(Value::Null, json!({"cost":20}), false), CENTS),
            None
        );
    }

    #[test]
    fn an_unsupported_alternative_must_not_remove_a_competing_column() {
        for alternative in [
            json!({"type":["string","number"]}),
            json!({"$ref":"#/properties/cost","type":"number"}),
            json!({"oneOf":[{"type":"integer"}],"allOf":[{"type":"number"}]}),
            json!({"anyOf":[{"type":"null"},{"oneOf":[{"type":"number"},{"type":"string"}]}]}),
        ] {
            let mut schema: Value = serde_json::from_str(CENTS).unwrap();
            schema["properties"]["estimate"] = alternative;
            schema["properties"]["estimate"]["description"] = json!("Price in cents");
            let mut turn = Turn::new();
            turn.advance(Value::Null);
            turn.advance(json!({"calls":[{"name":"price","args":{}}]}));
            turn.advance(json!({"readOK":true,"result":{"cost":20,"estimate":21},"outputSchema":schema.to_string()}));
            let current = json!({"price":schema.to_string()});
            assert!(turn.read_fields(&current.to_string(), 1).is_none());
        }
    }

    #[test]
    fn skip_files_screen_structured_output_and_actions() {
        for options in [
            json!({"hasFiles":true,"guidance":{}}),
            json!({"guidance":{"ephemeral":{}}}),
            json!({"structured":true,"guidance":{}}),
            json!({"op":"run","now":10,"question":"Price?","fresh":true,"version":"1",
                   "id":"00000000-0000-4000-8000-000000000001","nextId":"00000000-0000-4000-8000-000000000002",
                   "tools":["price","book"],"actions":{"book":{"id":"booking.update"}}}),
        ] {
            let turn = read(options, json!({"cost":20}), true);
            assert_eq!(snapshot(&turn, CENTS), None);
        }
    }
}
