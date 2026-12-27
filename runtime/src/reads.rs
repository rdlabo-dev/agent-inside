//! Previous lookups provide context, never current evidence or authorization.
//! Keep whole groups in their original turn and expire them even on turns without reads.
use crate::call_name;
use crate::policy::HISTORY_BYTES;
use crate::thread::portable_numbers;
use crate::types::{ActionSpec, Reads};
use serde_json::{Value, json};
use std::collections::BTreeMap;

const TURNS: usize = 4;

fn stored_bytes(tools: &Value) -> usize {
    r#","tools":"#.len() + tools.to_string().len()
}

impl Reads {
    pub(super) fn open(
        input: &Value,
        saved: &Value,
        tools: &[String],
        actions: &BTreeMap<String, ActionSpec>,
    ) -> Option<Self> {
        let allowed = input["readBindings"]
            .as_object()?
            .iter()
            .filter(|(name, id)| {
                (id.is_null() || id.is_string())
                    && tools.binary_search(name).is_ok()
                    && !actions.contains_key(*name)
            })
            .map(|(k, v)| (k.to_owned(), v.clone()))
            .collect::<BTreeMap<_, _>>();
        if allowed.is_empty() {
            return None;
        }
        let mut reads = Self {
            allowed,
            previous: BTreeMap::new(),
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
                let Some(group) = m.get("tools") else {
                    continue;
                };
                let valid = group.as_array().is_some_and(|entries| {
                    !entries.is_empty()
                        && entries.iter().all(|e| {
                            e.as_object().is_some_and(|o| {
                                o.len() == 3 + usize::from(e.get("toolId").is_some())
                            }) && e["input"].is_object()
                                && e.get("output").is_some()
                                && e["name"].as_str().is_some_and(|name| {
                                    names.iter().any(|n| n == name)
                                        && reads.allowed.get(name) == Some(&e["toolId"])
                                })
                        })
                });
                if !valid || !portable_numbers(group) {
                    break;
                }
                bytes += stored_bytes(group);
                if bytes > HISTORY_BYTES {
                    break;
                }
                reads
                    .previous
                    .insert(m["messageId"].as_u64()?, group.as_array()?.clone());
            }
        }
        Some(reads)
    }
    fn entries(&self, history: &[Value]) -> Option<Vec<Value>> {
        let mut current = Vec::new();
        for item in history {
            if !portable_numbers(item) {
                return None;
            }
            let name = call_name(&item["call"])?;
            let binding = self.allowed.get(name)?;
            let mut entry =
                json!({"name":name,"input":item["call"]["args"],"output":item["result"]});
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
            } else if let Some(group) = self.previous.get(&message["messageId"].as_u64()?) {
                group.clone()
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
            let group = Value::Array(toolset);
            bytes += stored_bytes(&group);
            if bytes > HISTORY_BYTES {
                break;
            }
            message["tools"] = group;
        }
        Some(())
    }
    pub(super) fn attach(&self, dialogue: &mut [Value], ids: &[u64], current: &[Value]) {
        if self.previous.is_empty() {
            return;
        }
        let mut budget = HISTORY_BYTES.saturating_sub(json!(dialogue).to_string().len());
        for (msg, id) in dialogue.iter_mut().rev().zip(ids.iter().rev()) {
            let Some(tools) = self.previous.get(id) else {
                continue;
            };
            let pairs: Vec<_> = tools
                .iter()
                .map(|t| json!({"call":{"name":t["name"],"args":t["input"]},"result":t["output"]}))
                .filter(|pair| !current.contains(pair))
                .collect();
            if pairs.is_empty() {
                continue;
            }
            // The field joins an existing object with a comma in place of the two braces.
            let extra = json!({"previousReads":pairs}).to_string().len() - 1;
            if extra > budget {
                break;
            }
            budget -= extra;
            msg["previousReads"] = Value::Array(pairs);
        }
    }
}
