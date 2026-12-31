//! Optional, model-only calculations over one complete set of authorized reads.
use crate::{LIMIT, REQUEST_LIMIT, Turn, call_name, decimal, plugin_id, types::Phase};
use serde_json::{Value, json};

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

    // The binding supplies the *current* visible definition. Never select a subset
    // of results or read a request that may already contain an earlier note.
    pub fn read_measurement(&self, schema: &str) -> Option<String> {
        if !matches!(self.phase, Phase::Generate | Phase::AnswerOnly)
            || self.has_actions()
            || self.has_files
            || self.guidance.ephemeral.is_some()
            || self.structured
            || self.incomplete_reads
            || self.session.as_ref().is_some_and(|s| s.saved_through != 0)
            || self.read_outputs.len() != 1
        {
            return None;
        }
        let (tool, original) = self.read_outputs.first_key_value()?;
        let definition: Value = serde_json::from_str(original.as_ref()?).ok()?;
        if definition["type"] != "object"
            || definition != serde_json::from_str::<Value>(schema).ok()?
        {
            return None;
        }
        let properties = definition["properties"]
            .as_object()
            .filter(|p| p.len() == 1)?;
        let (field, property) = properties.iter().next()?;
        let description = property["description"].as_str()?;
        let kind = property["type"].as_str()?;
        if field.trim().is_empty()
            || description.trim().is_empty()
            || !matches!(kind, "number" | "integer")
        {
            return None;
        }
        let mut values = Vec::new();
        for entry in &self.history {
            if call_name(&entry["call"])? != tool {
                return None;
            }
            let row = entry["result"].as_object().filter(|r| r.len() == 1)?;
            let value = decimal::canonical(&row.get(field)?.as_number()?.to_string())?;
            if kind == "integer" && value.contains('.') {
                return None;
            }
            values.push(value);
        }
        if values.is_empty() {
            return None;
        }
        Some(json!({"field":field,"description":description,"values":values}).to_string())
    }

    // Only a single complete reply can contribute. Pair each note with the
    // original result here, leaving the authoritative turn history untouched.
    pub fn read_facts(&self, replies: &str) -> Option<String> {
        if replies.len() > REQUEST_LIMIT {
            return None;
        }
        let replies: Value = serde_json::from_str(replies).ok()?;
        let [reply] = replies.as_array()?.as_slice() else {
            return None;
        };
        let [id, facts] = reply.as_array()?.as_slice() else {
            return None;
        };
        let plugin = id.as_str()?;
        let facts = facts.as_array()?;
        if !plugin_id::valid(plugin) || facts.len() != self.history.len() {
            return None;
        }
        let field = self.history.first()?["result"].as_object()?.keys().next()?;
        let mut results = Vec::new();
        let mut remaining = REQUEST_LIMIT;
        for (entry, fact) in self.history.iter().zip(facts) {
            let fact = fact
                .as_str()
                .filter(|s| !s.trim().is_empty() && s.len() <= LIMIT)?;
            let note = json!({"calculation":{"plugin":plugin,"field":field,"fact":fact}});
            let text = format!("{}\n{note}", entry["result"]);
            remaining = remaining.checked_sub(text.len())?;
            results.push(text);
        }
        serde_json::to_string(&results).ok()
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

    #[test]
    fn require_the_same_visible_definition_and_exact_result() {
        let turn = read(Value::Null, json!({"cost":20}), true);
        let snapshot = turn.read_measurement(CENTS).unwrap();
        let data: Value = serde_json::from_str(&snapshot).unwrap();
        assert_eq!(
            data,
            json!({"field":"cost","description":"Price in cents","values":["20"]})
        );
        for other in ["", "{}", &CENTS.replace("cents", "dollars")] {
            assert_eq!(turn.read_measurement(other), None);
        }
        for result in [
            json!({"cost":"20"}),
            json!({"cost":1.25}),
            json!({"cost":20,"invoice":4}),
            json!({"total":20}),
            json!({"cost":9007199254740992_u64}),
        ] {
            assert_eq!(
                read(Value::Null, result, true).read_measurement(CENTS),
                None
            );
        }
        assert_eq!(
            read(Value::Null, json!({"cost":20}), false).read_measurement(CENTS),
            None
        );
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
            assert_eq!(turn.read_measurement(CENTS), None);
        }
    }
}
