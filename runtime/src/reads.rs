//! Previous lookups provide context, never current evidence or authorization.
//! Keep whole groups in their original turn and expire them even on turns without reads.
use crate::call_name;
use crate::json::object;
use crate::policy::HISTORY_BYTES;
use crate::thread::portable_numbers;
use crate::types::{ActionSpec, JsonText, Reads};
use serde_json::Value;
use std::collections::BTreeMap;

const TURNS: usize = 4;

fn stored_bytes(tools: &[Value]) -> Option<usize> {
    Some(r#","tools":"#.len() + serde_json::to_string(tools).ok()?.len())
}

impl Reads {
    pub(super) fn open(
        input: &mut Value,
        saved: &Value,
        tools: &[String],
        actions: &BTreeMap<String, ActionSpec>,
    ) -> Option<Self> {
        let Value::Object(mut allowed) = input.get_mut("readBindings")?.take() else {
            return None;
        };
        allowed.retain(|name, id| {
            (id.is_null() || id.is_string())
                && tools.binary_search(name).is_ok()
                && !actions.contains_key(name)
        });
        if allowed.is_empty() {
            return None;
        }
        let mut reads = Self {
            allowed,
            previous: Vec::new(),
        };
        if let Some(messages) = saved["messages"].as_array()
            && saved["state"].get("action").is_none()
            && saved["state"]["id"] == input["id"]
            && let Some(names) = saved["state"]["tools"].as_array()
        {
            let mut bytes = 0;
            for m in messages
                .iter()
                .rev()
                .filter(|m| m["role"] == "assistant")
                .take(TURNS)
            {
                let Some(raw) = m.get("tools") else {
                    continue;
                };
                let Some(entries) = raw.as_array() else {
                    break;
                };
                // A read has one enclosing object on its original turn. Decode it
                // independently of the thread, also accepting native snapshots.
                let Some(group) = entries
                    .iter()
                    .map(|entry| match entry {
                        Value::String(raw) => serde_json::from_str(raw).ok(),
                        _ => Some(entry.clone()),
                    })
                    .collect::<Option<Vec<_>>>()
                else {
                    continue;
                };
                let valid = !group.is_empty()
                    && group.iter().all(|e| {
                        e.as_object()
                            .is_some_and(|o| o.len() == 3 + usize::from(e.get("toolId").is_some()))
                            && e["input"].is_object()
                            && e.get("output").is_some()
                            && e["name"].as_str().is_some_and(|name| {
                                names.iter().any(|n| n == name)
                                    && reads.allowed.get(name) == Some(&e["toolId"])
                            })
                            && portable_numbers(e)
                    });
                if !valid {
                    break;
                }
                bytes += stored_bytes(&group)?;
                if bytes > HISTORY_BYTES {
                    break;
                }
                reads.previous.push((m["messageId"].as_u64()?, group));
            }
        }
        Some(reads)
    }

    // At most TURNS groups survive, so a short scan is enough.
    fn group(&self, id: u64) -> Option<&[Value]> {
        self.previous
            .iter()
            .find_map(|(saved, tools)| (*saved == id).then_some(tools.as_slice()))
    }

    fn entries(&self, history: &[Value]) -> Option<Vec<Value>> {
        let mut current = Vec::new();
        for item in history {
            if !portable_numbers(item) {
                return None;
            }
            let name = call_name(&item["call"])?;
            let binding = self.allowed.get(name)?;
            let mut entry = object!({
                "name": name,
                "input": item["call"]["args"].clone(),
                "output": item["result"].clone(),
            });
            if !binding.is_null() {
                entry["toolId"] = binding.clone()
            }
            current.push(entry);
        }
        Some(current)
    }

    pub(super) fn capture(&self, history: &[Value], save: &mut Value) -> Option<()> {
        // Transformed arguments disqualify this turn only. Age earlier groups normally.
        let mut current = self.entries(history).unwrap_or_default();
        let mut bytes = 0;
        let mut seen: Vec<Value> = vec![];
        for (index, message) in save["messages"]
            .as_array_mut()?
            .iter_mut()
            .rev()
            .filter(|m| m["role"] == "assistant")
            .take(TURNS)
            .enumerate()
        {
            let mut toolset = if index == 0 {
                std::mem::take(&mut current)
            } else if let Some(group) = self.group(message["messageId"].as_u64()?) {
                group.to_vec()
            } else {
                continue;
            };
            toolset.retain(|t| {
                if seen.contains(t) {
                    return false;
                }
                seen.push(t.clone());
                true
            });
            if toolset.is_empty() {
                continue;
            }
            bytes += stored_bytes(&toolset)?;
            if bytes > HISTORY_BYTES {
                break;
            }
            message["tools"] = Value::Array(toolset);
        }
        Some(())
    }
    pub(super) fn attach(
        &self,
        dialogue: &mut [Value],
        ids: &[u64],
        current: &[Value],
        mut budget: usize,
    ) {
        if self.previous.is_empty() {
            return;
        }
        for (msg, id) in dialogue.iter_mut().rev().zip(ids.iter().rev()) {
            let Some(tools) = self.group(*id) else {
                continue;
            };
            let mut pairs: Vec<_> = tools
                .iter()
                .map(|t| {
                    let call = object!({ "name": t["name"].clone(), "args": t["input"].clone() });
                    object!({ "call": call, "result": t["output"].clone() })
                })
                .collect();
            // Charge the whole group so a repeat cannot pull older reads into the prompt.
            // The field joins an existing object with a comma in place of the two braces.
            let extra = object!({ "previousReads": pairs.clone() }).encoded().len() - 1;
            if extra > budget {
                break;
            }
            budget -= extra;
            pairs.retain(|pair| !current.contains(pair));
            if !pairs.is_empty() {
                msg["previousReads"] = Value::Array(pairs);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_registered_reads_keep_their_bindings() {
        let mut input = json!({"readBindings":{
            "lookup":"v1", "hours":null, "old":"v0", "book":null, "invalid":7
        }});
        let tools = ["book", "hours", "invalid", "lookup"].map(str::to_owned);
        let actions = BTreeMap::from([(
            "book".to_owned(),
            ActionSpec {
                id: "booking".to_owned(),
            },
        )]);
        let reads = Reads::open(&mut input, &Value::Null, &tools, &actions).unwrap();
        assert_eq!(
            Value::Object(reads.allowed),
            json!({"lookup":"v1", "hours":null})
        );
    }
}
