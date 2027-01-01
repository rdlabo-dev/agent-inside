//! Proposals affect one inference. The host validates and executes calls.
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

            "answer" if reads > 0 => {
                text(value)?;
            }
            "replacements" => {
                for entry in value.as_array()? {
                    if entry.as_object()?.len() != 2 || entry["readIndex"].as_u64()? >= reads as u64
                    {
                        return None;
                    }
                    entry.get("result")?;
                }
            }
            _ => return None,
        }
    }
    Some(())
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
        self.read_outputs.iter().all(|prior| {
            current[&prior.name]
                .as_str()
                .is_some_and(|now| prior.matches(now))
        })
    }

    pub fn hook_changes(stage: &str, replies: &str) -> Option<String> {
        let proposals: Value = serde_json::from_str(replies).ok()?;
        let mut changes = Value::Null;
        let mut remaining = LIMIT;
        let mut repair = None;
        let mut conflict = false;
        for item in proposals.as_array()? {
            if item.as_object().is_none_or(|o| o.len() != 1) {
                continue;
            }
            let (dest, value) = match stage {
                "afterGenerate"
                    if item["retry"].as_object().is_some_and(|o| o.len() == 1)
                        && text(&item["retry"]["feedback"]).is_some() =>
                {
                    (
                        &mut changes["retry"]["feedback"],
                        &item["retry"]["feedback"],
                    )
                }
                "validation" if text(&item["feedback"]).is_some() => {
                    (&mut changes["feedback"], &item["feedback"])
                }

                "validation"
                    if item["args"].is_object() && item.to_string().len() <= REQUEST_LIMIT =>
                {
                    let args = &item["args"];
                    conflict |= repair.replace(args).is_some_and(|prior| prior != args);
                    continue;
                }

                _ => continue,
            };
            let Some(left) =
                remaining.checked_sub(value.as_str()?.len() + usize::from(!dest.is_null()))
            else {
                continue;
            };
            remaining = left;
            append(dest, value);
        }
        if let Some(args) = repair.filter(|_| !conflict) {
            changes["args"] = args.clone();
        }
        (!changes.is_null()).then(|| changes.to_string())
    }
    // Every hook sees the original snapshot. Keep the original catalog
    // order even when a selector ranks it.
    pub fn plugin_changes(names: &str, read_count: usize, replies: &str) -> Option<String> {
        let names: Vec<String> = serde_json::from_str(names).ok()?;
        let offered: HashSet<_> = names.iter().map(String::as_str).collect();
        let proposals: Value = serde_json::from_str(replies).ok()?;
        let mut changes = Value::Null;
        let mut remaining = REQUEST_LIMIT;
        let mut answer = None;
        let mut multiple = false;
        let mut views: Vec<(u64, Option<&Value>)> = Vec::new();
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
            // A budget omission must not silence a conflicting answer or projection.
            let left = remaining.checked_sub(size);
            if let Some(text) = proposal.get("answer") {
                multiple |=
                    left.is_none() || answer.replace(text).is_some_and(|prior| prior != text);
            }
            if let Some(items) = proposal["replacements"].as_array() {
                for entry in items {
                    // The original read batch is small. Track only the indices a
                    // plugin actually touched, independent of any claimed count.
                    let index = entry["readIndex"].as_u64()?;
                    if let Some((_, candidate)) = views.iter_mut().find(|(k, _)| *k == index) {
                        *candidate = None;
                    } else {
                        views.push((index, left.map(|_| &entry["result"])));
                    }
                }
            }
            let Some(left) = left else {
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

        if let Some(text) = answer.filter(|_| !multiple) {
            changes["answer"] = text.clone();
        }

        for (index, candidate) in views {
            if let Some(view) = candidate {
                changes["replacements"][index.to_string()] = view.clone();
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
    fn show_only_uncontested_views_and_append_notes_to_projection() {
        let first =
            json!({"replacements":[{"readIndex":0,"result":null},{"readIndex":1,"result":2}]});
        let note = json!({"notes":[{"readIndex":1,"text":"preserve"}]});
        for pair in [json!([first, note]), json!([note, first])] {
            assert_eq!(
                changes(pair),
                json!({"replacements":{"0":null,"1":2},"notes":{"1":"preserve"}})
            );
        }
        for bad in [
            json!({"readIndex":2,"result":0}),
            json!({"readIndex":1,"other":1}),
        ] {
            assert_eq!(
                changes(json!([{"replacements":[bad],"context":"bad"},first])),
                json!({"replacements":{"0":null,"1":2}})
            );
        }
        assert_eq!(changes(json!([first, first, first])), Value::Null);
    }

    #[test]
    fn require_one_answer_after_reads_and_ignore_unsupported_controls() {
        assert_eq!(
            changes(json!([{"answer":"a"},{"answer":"a"}])),
            json!({"answer":"a"})
        );
        assert!(Turn::plugin_changes("[]", 0, r#"[{"answer":"premature"}]"#).is_none());
        assert_eq!(
            changes(json!([{"stop":{"reason":"ignored"},"answer":"bad"},{"answer":"ok"}])),
            json!({"answer":"ok"})
        );
        assert_eq!(
            changes(json!([{"context":"ok","answer":"a"},{"answer":"b"},{"answer":"c"}])),
            json!({"context":"ok"})
        );
        assert_eq!(
            changes(json!([{"answer":" "},{"answer":"ok"}])),
            json!({"answer":"ok"})
        );
    }
    #[test]
    fn review_consumes_budget_and_never_becomes_a_read_or_user_intent() {
        let mut turn = Turn::new();
        assert!(
            turn.advance(json!({"open":null,"guidance":{},"maxSteps":2}))
                .get("generate")
                .is_some()
        );
        let retry = turn.advance(json!({"pluginRetry":"check again"}));
        assert!(retry["generate"].as_str().unwrap().ends_with("check again"));
        assert_eq!(retry["history"], json!([]));
        assert_eq!(
            turn.advance(json!({"pluginRetry":"again"}))["stop"],
            "max_steps"
        );
    }

    #[test]
    fn invalid_stage_and_merged_retry() {
        let r = r#"[{"retry":{"feedback":"a"}},{"feedback":"bad"},{"retry":{"feedback":"b"}}]"#;
        assert_eq!(
            Turn::hook_changes("afterGenerate", r),
            Some(json!({"retry":{"feedback":"a\nb"}}).to_string())
        );
        assert_eq!(Turn::hook_changes("read", r), None);
    }

    #[test]
    fn optional_text_cannot_decide_conflicts() {
        let block = json!({"context":"x".repeat(16365)});
        for (one, two) in [("A", "B"), ("B", "A")] {
            let result = changes(json!([{"answer":one},block,block,block,block,{"answer":two}]));
            assert!(result.get("answer").is_none());
            let view = json!({"replacements":[{"readIndex":0,"result":one}]});
            let result =
                changes(json!([view,block,block,block,{"context":"x".repeat(16290)},view]));
            assert!(result.get("replacements").is_none());
        }
    }
    #[test]
    fn rejected_repair_never_reopens_tools() {
        let mut turn = Turn::new();
        turn.advance(json!({"open":null,"guidance":{},"maxSteps":3}));
        assert_eq!(
            turn.advance(json!({"invalidOutput":true}))["answerOnly"],
            true
        );
        assert_eq!(
            turn.advance(json!({"pluginRetry":"verify"}))["answerOnly"],
            true
        );
        assert_eq!(
            turn.advance(json!({"pluginRetry":"again"}))["stop"],
            "max_steps"
        );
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
