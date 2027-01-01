//! A hook may narrow one inference and append text. It never edits the turn.
use crate::{LIMIT, REQUEST_LIMIT, Turn, types::Phase};
use serde_json::{Value, json};
use std::collections::HashSet;

fn valid_id(id: &str) -> bool {
    id.starts_with(|c: char| c.is_ascii_lowercase())
        && id.split('-').all(|word| {
            !word.is_empty()
                && word
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        })
}

fn text(value: &Value) -> Option<&str> {
    value
        .as_str()
        .filter(|v| v.len() <= LIMIT && !v.trim().is_empty())
}

// Validate the whole proposal before changing anything, including the budget.
// In particular, an unknown name is not an instruction to hide all tools.
fn validate(reply: &Value, offered: &HashSet<&str>, reads: usize) -> Option<()> {
    for (key, value) in reply.as_object()? {
        match key.as_str() {
            "activeTools" => {
                for name in value.as_array()? {
                    if !offered.contains(name.as_str()?) {
                        return None;
                    }
                }
            }
            "context" => {
                text(value)?;
            }
            "notes" => {
                for note in value.as_array()? {
                    if note.as_object()?.len() != 2 || note["readIndex"].as_u64()? >= reads as u64 {
                        return None;
                    }
                    text(&note["text"])?;
                }
            }
            _ => return None,
        }
    }
    Some(())
}

fn same_schema(prior: &str, now: &str) -> bool {
    match (
        serde_json::from_str::<Value>(prior),
        serde_json::from_str::<Value>(now),
    ) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

fn append(target: &mut Value, text: &Value) {
    if let Value::String(prior) = target {
        prior.push('\n');
        prior.push_str(text.as_str().unwrap());
    } else {
        *target = text.clone();
    }
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
impl Turn {
    pub fn valid_plugins(ids: &str) -> bool {
        if ids.len() > REQUEST_LIMIT {
            return false;
        }
        let Ok(ids) = serde_json::from_str::<Vec<String>>(ids) else {
            return false;
        };
        let mut seen = HashSet::new();
        ids.iter()
            .all(|id| id.len() <= LIMIT && valid_id(id) && seen.insert(id.as_str()))
    }

    // This checks consistency only. Hosts must recheck live authorization
    // and disclose only public results from this turn, never saved history.
    pub fn reads_match(&self, schemas: &str) -> bool {
        if self.incomplete_reads
            || self.read_outputs.is_empty()
            || schemas.len() > REQUEST_LIMIT
            || !matches!(self.phase, Phase::Generate | Phase::AnswerOnly)
        {
            return false;
        }
        let Ok(current) = serde_json::from_str::<Value>(schemas) else {
            return false;
        };
        self.read_outputs.iter().all(|(name, original)| {
            let Some(prior) = original else { return false };
            let Some(now) = current[name].as_str() else {
                return false;
            };
            prior == now || same_schema(prior, now)
        })
    }

    // Every hook sees the original snapshot. Keep the original catalog
    // order even when a selector ranks it.
    pub fn plugin_changes(names: &str, read_count: usize, replies: &str) -> Option<String> {
        let names: Vec<String> = serde_json::from_str(names).ok()?;
        let offered: HashSet<_> = names.iter().map(String::as_str).collect();
        let proposals: Value = serde_json::from_str(replies).ok()?;
        let mut changes = Value::Null;
        let mut remaining = REQUEST_LIMIT;
        for proposal in proposals.as_array()? {
            if validate(proposal, &offered, read_count).is_none() {
                continue;
            }
            let size = proposal.to_string().len();
            if size > REQUEST_LIMIT {
                continue;
            }
            if let Some(selected) = proposal["activeTools"].as_array() {
                let keep: HashSet<_> = selected.iter().filter_map(Value::as_str).collect();
                let active = &mut changes["activeTools"];
                if active.is_null() {
                    *active = json!(names);
                }
                active
                    .as_array_mut()?
                    .retain(|name| keep.contains(name.as_str().unwrap()));
            }
            // Limits can drop optional text, never reopen a filtered tool.
            let Some(left) = remaining.checked_sub(size) else {
                continue;
            };
            remaining = left;
            if let Some(context) = proposal.get("context") {
                append(&mut changes["context"], context);
            }
            if let Some(notes) = proposal["notes"].as_array() {
                for note in notes {
                    let index = note["readIndex"].to_string();
                    append(&mut changes["notes"][index], &note["text"]);
                }
            }
        }
        (!changes.is_null()).then(|| changes.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn changes(replies: Value) -> Value {
        let value = Turn::plugin_changes(r#"["first","second","third"]"#, 2, &replies.to_string());
        value.map_or(Value::Null, |s| serde_json::from_str(&s).unwrap())
    }

    #[test]
    fn ids_are_unique_and_portable() {
        assert!(Turn::valid_plugins(r#"["stock","next-day-2"]"#));
        for ids in [r#"["x","x"]"#, r#"["1x"]"#, r#"["a--b"]"#, r#"[null]"#] {
            assert!(!Turn::valid_plugins(ids));
        }
    }

    #[test]
    fn intersect_in_catalog_order_and_append_in_registration_order() {
        assert_eq!(
            changes(json!([
                {"activeTools":["third","second","first"], "context":"one",
                 "notes":[{"readIndex":1,"text":"a"},{"readIndex":0,"text":"b"}]},
                {"activeTools":["third","first"],"context":"two",
                 "notes":[{"readIndex":1,"text":"c"},{"readIndex":1,"text":"d"}]}
            ])),
            json!({"activeTools":["first","third"],"context":"one\ntwo","notes":{"0":"b","1":"a\nc\nd"}})
        );
        assert_eq!(
            changes(json!([{"activeTools":[]},{"activeTools":["first"]}])),
            json!({"activeTools":[]})
        );
        assert_eq!(changes(json!([{},{"notes":[]}])), Value::Null);
    }

    #[test]
    fn invalid_proposals_have_no_effect_even_on_the_next_proposals_budget() {
        let mut bad = vec![
            json!({"activeTools":["hidden"],"context":"ignore"}),
            json!({"activeTools":null,"context":"ignore"}),
            json!({"activeTools":[],"context":"  "}),
            json!({"activeTools":[],"notes":[{"readIndex":0,"text":"ok"},{"readIndex":2,"text":"bad"}]}),
            json!({"context":"ignore","notes":[{"readIndex":false,"text":"bad"}]}),
            json!({"context":"ignore","notes":[{"readIndex":0,"text":"bad","extra":1}]}),
            json!({"context":"ignore","other":[]}),
            json!({"activeTools":[],"context":"界".repeat(LIMIT/3+1)}),
            json!({"activeTools":[],"notes":vec![json!({"readIndex":0,"text":"x".repeat(LIMIT)});4]}),
        ];
        bad.push(json!({"activeTools":["first"],"context":"kept"}));
        assert_eq!(
            changes(Value::Array(bad)),
            json!({"activeTools":["first"],"context":"kept"})
        );
    }

    #[test]
    fn only_a_complete_current_batch_with_the_original_public_definition() {
        for schema in ["{}", r#"{"type":"string"}"#] {
            let schemas = json!({"lookup":schema}).to_string();
            for verified in [false, true] {
                let mut turn = Turn::new();
                turn.advance(Value::Null);
                assert!(!turn.reads_match(&schemas));
                turn.advance(json!({"calls":[{"name":"lookup","args":{}}]}));
                turn.advance(json!({"readOK":verified,"result":"ok","outputSchema":schema}));
                assert_eq!(turn.reads_match(&schemas), verified);
                for other in ["{}", r#"{"lookup":"false"}"#, r#"{"lookup":null}"#] {
                    assert!(!turn.reads_match(other));
                }
            }
        }
    }

    #[test]
    fn do_not_pass_a_truncated_batch_as_complete() {
        let mut turn = Turn::new();
        turn.advance(json!({"open":null,"guidance":{},"maxSteps":1}));
        let cmd=turn.advance(json!({"calls":[{"name":"lookup","args":{"key":"a"}},{"name":"lookup","args":{"key":"b"}}]}));
        assert_eq!(cmd["read"]["name"], "lookup");
        let cmd = turn.advance(json!({"readOK":true,"result":"a","outputSchema":"{}"}));
        assert_eq!(cmd["answerOnly"], true);
        assert!(!turn.reads_match(r#"{"lookup":"{}"}"#));
    }
}
