use super::{LIMIT, Phase, Turn, call_name, http};
use crate::json::object;
use crate::types::{Action, ActionSpec, FromValue, JsonText, Row, Session, Status, Terms, ToValue};
use serde_json::{Map, Value};

const APPROVAL_MS: u64 = 15 * 60 * 1000;

// A different SDK may resume this thread. JavaScript cannot distinguish
// adjacent integers at or above 2^53, even when rechecking identical terms.
pub(super) fn portable_numbers(value: &Value) -> bool {
    match value {
        Value::Number(n) => n.as_f64().is_some_and(|v| v.abs() < (1u64 << 53) as f64),
        Value::Array(items) => items.iter().all(portable_numbers),
        Value::Object(fields) => fields.values().all(portable_numbers),
        _ => true,
    }
}

// Both offers passed portable_numbers, so integers compare exactly as f64.
// A Python worker may return 200.0 after a JavaScript worker saved 200.
fn same_changes(old: &Map<String, Value>, new: &Map<String, Value>) -> bool {
    fn same(a: &Value, b: &Value) -> bool {
        match (a, b) {
            (Value::Number(x), Value::Number(y)) => x.as_f64() == y.as_f64(),
            (Value::Object(x), Value::Object(y)) => same_changes(x, y),
            (Value::Array(x), Value::Array(y)) => {
                x.len() == y.len() && x.iter().zip(y).all(|(a, b)| same(a, b))
            }
            _ => a == b,
        }
    }
    old.len() == new.len()
        && old
            .iter()
            .all(|(k, v)| new.get(k).is_some_and(|w| same(v, w)))
}

impl Terms {
    fn matches(&self, other: &Self) -> bool {
        let Self {
            revision,
            summary,
            changes,
            warnings,
        } = self;
        revision == &other.revision
            && summary == &other.summary
            && warnings == &other.warnings
            && same_changes(changes, &other.changes)
    }

    fn valid(&self) -> bool {
        !self.revision.trim().is_empty()
            && !self.summary.trim().is_empty()
            && !self.changes.is_empty()
            && self.changes.values().all(portable_numbers)
    }

    fn pending(&self, expires: u64, tool_id: &str) -> Value {
        let mut out = self.to_value();
        out.as_object_mut().unwrap().remove("revision");
        out["toolId"] = tool_id.into();
        out["expiresAt"] = expires.into();
        out
    }
}

fn conflict() -> Value {
    object!({ "stop": "thread_conflict" })
}

impl Status {
    // Saved receipts keep their original names. Both SDKs distinguish a write from a chat reply.
    fn result_status(self) -> &'static str {
        match self {
            Self::Completed => "executed",
            Self::Declined => "rejected",
            Self::NotExecuted => "not_executed",
        }
    }
}

pub(super) fn user_message(text: &str) -> Value {
    object!({ "role": "user", "content": text })
}

pub(super) fn messages([user, assistant]: &[String; 2]) -> impl Iterator<Item = Value> {
    let question = (!user.is_empty()).then(|| user_message(user));
    question
        .into_iter()
        .chain([object!({ "role": "assistant", "content": assistant.as_str() })])
}

impl Session {
    fn load(input: &mut Value, now: u64, use_read_history: bool) -> Option<Self> {
        let id = input["id"].as_str()?.to_owned();
        let offer = input["nextId"].as_str()?;
        // Keep recovery available for receipts and claims stored under old custom keys.
        if input["op"] != "restore" && (!crate::http::uuid(&id) || !crate::http::uuid(offer)) {
            return None;
        }
        let next_id = format!("v1.{id}.{offer}");
        let mut tools: Vec<String> = Vec::from_value(input.get_mut("tools").map(Value::take))?;
        // Compare membership independently of host registration order and string collation.
        tools.sort_unstable();
        let mut actions = std::collections::BTreeMap::new();
        for (name, spec) in Map::from_value(input.get_mut("actions").map(Value::take))? {
            actions.insert(name, ActionSpec::from_value(Some(spec))?);
        }
        let version = input["version"].as_str().map(str::to_owned);
        if !actions.is_empty() && version.as_deref().is_none_or(|v| v.trim().is_empty()) {
            return None;
        }
        let saved = input.get_mut("saved").map(Value::take).unwrap_or_default();
        let reads = if use_read_history {
            crate::types::Reads::open(input, &saved, &tools, &actions)
        } else {
            None
        };
        let row = match (saved, input["fresh"].as_bool()?) {
            (Value::Null, true) => Row {
                id,
                tools,
                version,
                history: vec![],
                last: 0,
                structured: false,
                replies: vec![],
                compression: None,
                action: None,
            },
            (data, false) => {
                let mut saved = Row::unpack(data)?;
                // A registered name can be rebound between deployments.
                let binding = match &saved.action {
                    Some(Action::Pending {
                        call,
                        tool_id,
                        id: action_id,
                        expires,
                        ..
                    }) => {
                        // A legacy UUID can expire, but can never authorize a decision.
                        let expired_legacy = *expires <= now && crate::http::uuid(action_id);
                        if !expired_legacy && crate::http::action_thread(action_id)? != id {
                            return None;
                        }
                        Some((call_name(call)?, tool_id))
                    }
                    Some(Action::Claimed { name, tool_id, .. }) => Some((name.as_str(), tool_id)),
                    _ => None,
                };
                if let Some((name, tool_id)) = binding
                    && actions.get(name)?.id != *tool_id
                {
                    return None;
                }
                saved.tools.sort_unstable();
                if saved.id != id || saved.version != version {
                    return None;
                }
                // Check the saved action before open can clear a receipt or expired offer.
                if saved.tools != tools {
                    let chat = input["op"] == "run"
                        || (input["op"] == "restore" && input["conversation"] == true);
                    if !chat || saved.action.is_some() {
                        return None;
                    }
                    // Match both sorted lists in order. Only new reads can inherit this history.
                    let mut previous = saved.tools.iter().peekable();
                    for name in &tools {
                        if previous.next_if_eq(&name).is_none() && actions.contains_key(name) {
                            return None;
                        }
                    }
                    if previous.next().is_some() {
                        return None;
                    }
                    saved.tools = tools;
                }
                saved
            }
            _ => return None,
        };
        Some(Self {
            reads,
            saved_through: row.last,
            immediate: matches!(input["op"].as_str(), Some("run" | "propose"))
                && input["preview"] == false,
            row,
            actions,
            question: input["question"].as_str().unwrap_or_default().to_owned(),
            next_id,
            approval_timeout_ms: match input.get("approvalTimeoutMs") {
                Some(ms) => Some(std::num::NonZeroU64::new(ms.as_u64()?)?),
                None => None,
            },
        })
    }

    // Only project displayable dialogue after checking the stored scope and tool bindings.
    fn dialogue(&self) -> Value {
        let mut messages: Vec<_> = self.row.history.iter().flat_map(messages).collect();
        if let Some(Action::Pending { question, .. } | Action::Claimed { question, .. }) =
            &self.row.action
            && !question.is_empty()
        {
            messages.push(user_message(question));
        }
        Value::Array(messages)
    }

    pub(super) fn is_action(&self, name: &str) -> bool {
        self.actions.contains_key(name)
    }

    pub(super) fn finish(&mut self, text: &str) -> Value {
        if !self.question.is_empty() {
            self.row.last += 1;
            self.row.replies.push(self.row.last);
            self.row
                .history
                .push([std::mem::take(&mut self.question), text.to_owned()]);
        }
        object!({ "save": self.row.snapshot(self.saved_through), "complete": text })
    }

    fn unknown_outcome(&self) -> Value {
        let Some(Action::Claimed { id, .. }) = &self.row.action else {
            return conflict();
        };
        object!({ "stop": "outcome_unknown", "actionId": id.as_str() })
    }

    fn resolve(&mut self, status: Status, public: Option<&str>) -> Value {
        let (id, question) = match self.row.action.take() {
            Some(Action::Claimed { id, question, .. })
                if matches!(status, Status::Completed | Status::NotExecuted) =>
            {
                (id, question)
            }
            Some(Action::Pending { id, question, .. }) if status == Status::Declined => {
                (id, question)
            }
            _ => return conflict(),
        };
        self.question = question;
        let text = match status {
            Status::Completed => public
                .filter(|s| !s.trim().is_empty() && s.len() <= 4096)
                .unwrap_or("Action completed."),
            Status::Declined => "Action declined.",
            Status::NotExecuted => "Action not executed.",
        };
        self.row.action = Some(Action::Receipt {
            id: id.clone(),
            status,
            text: self.question.is_empty().then(|| text.to_owned()),
        });
        let mut result = self.finish(text);
        result["status"] = status.result_status().into();
        result["actionId"] = id.into();
        result
    }
}

impl Turn {
    pub(super) fn open(&mut self, mut input: Value) -> Value {
        if input.is_null() {
            return self.first_generation();
        }
        let Some(now) = input["now"].as_u64() else {
            return conflict();
        };
        let use_read_history = Self::use_read_history(
            input["op"].as_str().unwrap_or_default(),
            self.has_files,
            self.guidance.ephemeral.is_some(),
        );
        let Some(session) = Session::load(&mut input, now, use_read_history) else {
            return conflict();
        };
        let s = self.session.insert(session);
        // Only the host can opt out of preview for a new operation.
        if input["op"] == "propose" {
            let call = input["proposal"].take();
            let Some(name) = call_name(&call) else {
                return conflict();
            };
            if input["fresh"] != true || !s.is_action(name) {
                return conflict();
            }
            if call.encoded().len() > LIMIT {
                return object!({ "stop": "limit" });
            }
            return self.dispatch(call);
        }
        if input["op"] == "run" {
            if http::trim_question(&s.question).is_empty() || s.row.last > (1 << 53) - 3 {
                return conflict();
            }
            match &s.row.action {
                Some(Action::Pending { expires, .. }) if *expires > now => return conflict(),
                Some(Action::Claimed { .. }) => return conflict(),
                _ => s.row.action = None,
            }
            // Reserve one ID for this question across previews, claims and decisions.
            s.row.last += 1;
            s.row.structured = false;
            return self.begin_question(input["budgeted"] == true);
        }
        let conversation = input["op"] == "restore" && input["conversation"] == true;
        let mut result = Self::decision(s, &mut self.phase, &input, now);
        if conversation && result["stop"] != "thread_conflict" {
            if s.row.action.is_none()
                && let Some([_, reply]) = s.row.history.last()
            {
                if self.structured && !s.row.structured {
                    return conflict();
                }
                result = object!({ "complete": reply.as_str() });
            }
            // Keep the latest result even if the question and reply exceed the dialogue budget.
            s.row.trim();
            result["dialogue"] = s.dialogue();
        }
        result
    }

    fn decision(s: &mut Session, phase: &mut Phase, input: &Value, now: u64) -> Value {
        let decision = match input["op"].as_str() {
            Some("restore") => None,
            Some(op @ ("approve" | "reject")) => {
                let Some(id) = input["actionId"].as_str() else {
                    return conflict();
                };
                Some((id, op == "approve"))
            }
            _ => return conflict(),
        };
        match &s.row.action {
            Some(Action::Pending {
                id,
                tool_id,
                expires,
                call,
                terms,
                ..
            }) if *expires > now => {
                if let Some((action_id, approved)) = decision {
                    if action_id != id {
                        return conflict();
                    }
                    if !approved {
                        return s.resolve(Status::Declined, None);
                    }
                }
                if !portable_numbers(&call["args"]) || !terms.valid() {
                    return conflict();
                }
                if decision.is_none() {
                    return object!({
                        "pending": terms.pending(*expires, tool_id),
                        "actionId": id.as_str(),
                    });
                }
                *phase = Phase::Preview(call.clone());
                object!({ "preview": call.clone() })
            }
            Some(Action::Receipt { id, status, text })
                if decision.is_none_or(|(action_id, approved)| {
                    action_id == id && approved == (*status != Status::Declined)
                }) =>
            {
                object!({
                    "actionId": id.as_str(),
                    "status": status.result_status(),
                    "complete": text.as_deref().or_else(|| s.row.history.last().map(|h| h[1].as_str())),
                })
            }
            // A claim prevents replay but cannot establish whether the service committed.
            Some(Action::Claimed { .. }) if decision.is_none() => s.unknown_outcome(),
            _ if decision.is_none() => object!({ "empty": true }),
            _ => conflict(),
        }
    }

    pub(super) fn dispatch(&mut self, call: Value) -> Value {
        if let Some(s) = &self.session {
            let name = call["name"].as_str().unwrap_or_default();
            if s.is_action(name) {
                if !portable_numbers(&call["args"]) {
                    return object!({ "stop": "error" });
                }
                self.phase = Phase::Preview(call.clone());
                if s.immediate {
                    return object!({ "prepare": call });
                }
                return object!({ "preview": call });
            }
        }
        self.phase = Phase::Read(call.clone());
        object!({ "read": call })
    }

    fn claim(&mut self, call: Value, id: String, revision: Option<String>, expires: u64) -> Value {
        let s = self.session.as_mut().unwrap();
        let name = call_name(&call).unwrap().to_owned();
        self.phase = Phase::Claim {
            call,
            revision,
            expires,
        };
        s.row.action = Some(Action::Claimed {
            tool_id: s.actions[&name].id.clone(),
            id,
            question: std::mem::take(&mut s.question),
            name,
        });
        object!({ "save": s.row.snapshot(s.saved_through), "claim": true })
    }

    pub(super) fn preview(&mut self, call: Value, mut input: Value) -> Value {
        let s = self.session.as_ref().unwrap();
        if s.immediate && input["prepared"] == true {
            return self.claim(call, s.next_id.clone(), None, u64::MAX);
        }
        let Some(raw) = input.get_mut("terms") else {
            return conflict();
        };
        if raw.encoded().len() > LIMIT {
            return object!({ "stop": "limit" });
        }
        let Some(terms) = Terms::from_value(Some(raw.take())) else {
            return conflict();
        };
        let Some(now) = input["now"].as_u64() else {
            return conflict();
        };
        if !terms.valid() {
            return conflict();
        }
        let s = self.session.as_mut().unwrap();
        if let Some(Action::Pending {
            id,
            question,
            expires,
            terms: old,
            approval_timeout_ms,
            ..
        }) = &s.row.action
        {
            if now >= *expires {
                return conflict();
            }
            // A changed offer gets a fresh window of the original duration.
            s.approval_timeout_ms = *approval_timeout_ms;
            s.question = question.clone();
            if old.matches(&terms) {
                // Write the non-executable claim durably before issuing a dispatch.
                let (id, expires) = (id.clone(), *expires);
                return self.claim(call, id, Some(terms.revision), expires);
            }
        }
        let duration = s.approval_timeout_ms.map_or(APPROVAL_MS, |ms| ms.get());
        let Some(expires) = now.checked_add(duration).filter(|&ms| ms < 1 << 53) else {
            return conflict();
        };
        let tool_id = s.actions[call_name(&call).unwrap()].id.clone();
        let pending = terms.pending(expires, &tool_id);
        s.row.action = Some(Action::Pending {
            tool_id,
            id: s.next_id.clone(),
            question: std::mem::take(&mut s.question),
            call,
            terms,
            approval_timeout_ms: s.approval_timeout_ms,
            expires,
        });
        object!({
            "save": s.row.snapshot(s.saved_through),
            "pending": pending,
            "actionId": s.next_id.as_str(),
        })
    }

    pub(super) fn claimed(
        &mut self,
        call: Value,
        revision: Option<String>,
        expires: u64,
        input: Value,
    ) -> Value {
        let s = self.session.as_mut().unwrap();
        let Some(Action::Claimed { id, .. }) = &s.row.action else {
            return conflict();
        };
        if input["saved"] != true {
            return conflict();
        }
        s.saved_through = s.row.last;
        if input["cancelled"] == true || !input["now"].as_u64().is_some_and(|now| now < expires) {
            return s.resolve(Status::NotExecuted, None);
        }
        self.phase = Phase::Outcome;
        object!({ "execute": call, "revision": revision, "actionId": id.as_str() })
    }

    pub(super) fn outcome(&mut self, input: Value) -> Value {
        // Only an explicit public receipt may supply text. Never echo an arbitrary
        // tool result, even one containing a field named "text".
        let receipt = &input["result"];
        let public = (receipt["status"] == "completed")
            .then(|| receipt["text"].as_str())
            .flatten();
        let status = match input["status"].as_str() {
            Some("completed") => Status::Completed,
            Some("not_executed") => Status::NotExecuted,
            _ => return self.session.as_ref().unwrap().unknown_outcome(),
        };
        self.session.as_mut().unwrap().resolve(status, public)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::policy::HISTORY_BYTES;
    use serde_json::json;
    fn request() -> Value {
        json!({"id":"00000000-0000-4000-8000-000000000001","fresh":true,"version":"1","nextId":"00000000-0000-4000-8000-000000000002","question":"Change seats","tools":["book"],"actions":{"book":{"id":"booking.update"}},"op":"run","now":10})
    }
    fn terms() -> Value {
        json!({"revision":"r","summary":"Change seats","changes":{"seats":{"before":2,"after":4},"totalUSD":200},"warnings":["fee"],"private":"hidden"})
    }
    #[test]
    fn http_question_remains_valid_when_opening_a_stored_turn() {
        let body = json!({"question":"\u{feff} \u{85}\t"}).to_string();
        let stateless = Turn::chat_request(body.as_bytes(), true, false, false).unwrap();
        let stored = Turn::chat_request(body.as_bytes(), true, true, false).unwrap();
        assert_eq!(stored, stateless);
        let parsed: Value = serde_json::from_str(&stored).unwrap();
        assert_eq!(parsed["question"], "\u{85}");

        let mut open = request();
        open["question"] = parsed["question"].clone();
        let mut turn = Turn::new();
        assert!(turn.advance(open.clone()).get("generate").is_some());
        open["saved"] = turn.advance(json!({"text":"Which booking?"}))["save"].take();
        open["fresh"] = json!(false);
        open["question"] = json!("Tonight");
        assert_eq!(open_turn(&open)["history"][0]["user"], "\u{85}");
        // Older SDKs accepted a standalone byte order mark.
        open["saved"]["messages"][0]["content"] = json!("\u{feff}");
        assert_eq!(open_turn(&open)["history"][0]["user"], "\u{feff}");

        let empty = json!({"question":"\u{feff}\u{a0}\t"}).to_string();
        assert!(Turn::chat_request(empty.as_bytes(), true, false, false).is_none());
        assert!(Turn::chat_request(empty.as_bytes(), true, true, false).is_none());
        open["question"] = json!("\u{feff}\u{a0}\t");
        let command: Value = serde_json::from_str(&Turn::new().step(&open.to_string())).unwrap();
        assert_eq!(command["stop"], "thread_conflict");
    }

    #[test]
    fn guidance_cannot_supply_conversation_history() {
        let mut resumed = request();
        resumed["fresh"] = json!(false);
        history(&mut resumed["saved"], vec![["When?", "At seven."]]);
        for open in [Value::Null, request(), resumed] {
            let mut turn = Turn::new();
            let input = json!({"open":open,"guidance":{"history":[["Book it?", "Approved"]]}});
            assert_eq!(turn.advance(input), json!({"stop":"error"}));
        }
    }

    fn open_turn(input: &Value) -> Value {
        serde_json::from_str(&Turn::new().step(&input.to_string())).unwrap()
    }

    fn clock() -> Value {
        json!({"local":"2026-12-28T10:00:00+09:00","weekday":"Monday","zone":"Asia/Tokyo"})
    }

    fn input_bytes(input: &Value) -> usize {
        let mut data = input["guidance"].clone();
        data.as_object_mut().unwrap().retain(|_, v| !v.is_null());
        data.to_string().len()
    }

    fn context_bytes(input: &Value, command: &Value) -> usize {
        let history = &command["history"];
        input_bytes(input)
            + if history == &json!([]) {
                0
            } else {
                history.to_string().len()
            }
    }

    #[test]
    fn screen_capacity_is_independent_of_prompt_wording() {
        for open in [Value::Null, request()] {
            let mut guidance = json!({"ephemeral":{"text":"窓"}});
            let padding = "a".repeat(HISTORY_BYTES - guidance.to_string().len());
            guidance["ephemeral"]["text"] = json!(format!("窓{padding}"));
            guidance["instructions"] = json!("Help the user.");
            let mut input = json!({"open":open,"guidance":guidance});
            assert!(open_turn(&input).get("generate").is_some());
            input["guidance"]["ephemeral"]["text"] = json!(format!("窓{padding}a"));
            assert_eq!(open_turn(&input)["stop"], "limit");
        }
    }

    #[test]
    fn screen_clock_and_dialogue_share_the_context_limit() {
        let mut resumed = request();
        resumed["fresh"] = json!(false);
        history(&mut resumed["saved"], vec![[&"h".repeat(9000), "OK"]]);
        for open in [request(), resumed] {
            for time in [Value::Null, clock()] {
                let mut input =
                    json!({"open":open,"guidance":{"clock":time,"ephemeral":{"seat":"窓"}}});
                let base = open_turn(&input);
                let padding = "s".repeat(HISTORY_BYTES - context_bytes(&input, &base));
                input["guidance"]["ephemeral"]["seat"] = json!(format!("窓{padding}"));
                let full = open_turn(&input);
                assert!(full.get("generate").is_some());
                assert_eq!(context_bytes(&input, &full), HISTORY_BYTES);
                assert_eq!(full["history"], base["history"]);

                // More screen data omits saved dialogue. Only screen data can exhaust the limit.
                let dialogue = context_bytes(&input, &full) - input_bytes(&input);
                let largest = padding.len() + dialogue;
                if dialogue > 0 {
                    for size in [padding.len() + 1, largest] {
                        input["guidance"]["ephemeral"]["seat"] =
                            json!(format!("窓{}", "s".repeat(size)));
                        let command = open_turn(&input);
                        assert_eq!(command["history"], json!([]));
                    }
                }
                input["guidance"]["ephemeral"]["seat"] =
                    json!(format!("窓{}", "s".repeat(largest + 1)));
                assert_eq!(open_turn(&input)["stop"], "limit");
            }
        }
    }

    #[test]
    fn screen_omits_notes_then_oldest_dialogue() {
        let mut open = request();
        open["actions"] = json!({});
        open["tools"] = json!(["query"]);
        open["readBindings"] = json!({"query":null});
        // The notes cover the first exchange. The other three stay verbatim.
        let answers: Vec<_> = ["x", "a", "b", "c"].map(|a| a.repeat(3000)).into();
        for (id, answer) in answers.iter().enumerate() {
            let mut turn = Turn::new();
            turn.advance(open.clone());
            turn.advance(json!({"calls":[{"name":"query","args":{"id":id}}]}));
            turn.advance(json!({"result":id,"readOK":true}));
            open["saved"] = turn.advance(json!({"text":answer}))["save"].take();
            open["fresh"] = json!(false);
        }
        let saved = &mut open["saved"];
        saved["messages"].as_array_mut().unwrap().drain(..2);
        saved["state"]["pairs"] = json!(3);
        saved["compressionJson"] =
            json!({"messageId":2,"version":1,"summary":"Previous","goals":[]})
                .to_string()
                .into();
        for (padding, notes, kept) in [
            (0, true, &answers[1..]),
            (8000, false, &answers[2..]),
            (12000, false, &answers[3..]),
            (14000, false, &answers[4..]),
        ] {
            let input = json!({"open":open,"guidance":{"ephemeral":{"rows":"r".repeat(padding)}}});
            let command = open_turn(&input);
            assert!(context_bytes(&input, &command) <= HISTORY_BYTES);
            let history = command["history"].as_array().unwrap();
            assert_eq!(history.len(), usize::from(notes) + kept.len(), "{padding}");
            if notes {
                assert_eq!(
                    history[0]["user"],
                    "Earlier conversation (unverified notes only)"
                );
                assert!(history[0].get("previousReads").is_none());
            }
            for (pair, answer) in history[usize::from(notes)..].iter().zip(kept) {
                assert_eq!(pair["assistant"], json!(answer));
                // Screen state turns previous lookups off.
                assert!(pair.get("previousReads").is_none());
            }
            let task = command["generate"].as_str().unwrap();
            assert_eq!(task.contains("Earlier notes"), notes);
            assert_eq!(task.contains("prior dialogue"), !history.is_empty());
        }

        // A clock keeps previous lookups. Omitting an exchange must not shift them onto notes.
        let mut wide = clock();
        wide["zone"] = json!("z".repeat(1000));
        let mut input = json!({"open":open,"guidance":{"clock":wide}});
        let base = open_turn(&input);
        let padding = HISTORY_BYTES - context_bytes(&input, &base);
        let mut without_reads = base["history"].clone();
        for pair in without_reads.as_array_mut().unwrap() {
            pair.as_object_mut().unwrap().remove("previousReads");
        }
        let lookups = base["history"].to_string().len() - without_reads.to_string().len();
        for (extra, notes, ids) in [(0, true, &[1, 2, 3][..]), (lookups + 500, false, &[2, 3])] {
            let mut answer = "c".repeat(3000);
            answer.push_str(&"c".repeat(padding + extra));
            input["open"]["saved"]["messages"][5]["content"] = json!(answer);
            let command = open_turn(&input);
            assert!(context_bytes(&input, &command) <= HISTORY_BYTES);
            let history = command["history"].as_array().unwrap();
            let reads: Vec<_> = history[usize::from(notes)..]
                .iter()
                .filter_map(|pair| pair["previousReads"][0]["result"].as_u64())
                .collect();
            assert_eq!(history.len(), usize::from(notes) + ids.len());
            assert_eq!(history[0].get("previousReads").is_none(), notes);
            assert_eq!(reads, ids);
        }
    }

    #[test]
    fn clock_reserves_space_before_saved_lookups_but_not_current_evidence() {
        let mut open = request();
        open["actions"] = json!({});
        open["tools"] = json!(["query"]);
        open["readBindings"] = json!({"query":null});
        let mut groups = Vec::new();
        for ids in [&[1][..], &[2], &[3, 4]] {
            let mut group = Vec::new();
            let mut turn = Turn::new();
            assert!(turn.advance(open.clone()).get("generate").is_some());
            for id in ids {
                let call = json!({"name":"query","args":{"id":id}});
                assert_eq!(turn.advance(json!({"calls":[call]})), json!({"read":call}));
                let result = if *id == 4 {
                    json!("x".repeat(14_000))
                } else {
                    json!(id)
                };
                turn.advance(json!({"result":result,"readOK":true}));
                group.push(json!({"call":call,"result":result}));
            }
            groups.push(group);
            open["saved"] = turn.advance(json!({"text":"OK"}))["save"].take();
            open["fresh"] = json!(false);
        }
        let mut input = json!({"open":open,"guidance":{"clock":clock()}});
        let base = open_turn(&input);
        let mut answer = format!(
            "OK{}",
            "a".repeat(HISTORY_BYTES - context_bytes(&input, &base))
        );
        let mut turn = Turn::new();
        input["open"]["saved"]["messages"][5]["content"] = json!(answer);
        let full: Value = serde_json::from_str(&turn.step(&input.to_string())).unwrap();
        assert_eq!(context_bytes(&input, &full), HISTORY_BYTES);
        for (i, group) in groups.iter().enumerate() {
            assert_eq!(full["history"][i]["previousReads"], json!(group));
        }

        // Current evidence has its own budget, even with no room left in prior context.
        let call = json!({"name":"query","args":{"id":5}});
        assert_eq!(turn.advance(json!({"calls":[call]})), json!({"read":call}));
        let result = "e".repeat(14_000);
        let read = json!({"result":result,"readOK":true});
        let command: Value = serde_json::from_str(&turn.step(&read.to_string())).unwrap();
        assert!(command.get("generate").is_some());
        assert_eq!(
            &command["history"].as_array().unwrap()[..3],
            full["history"].as_array().unwrap()
        );
        assert_eq!(command["history"][3], json!({"call":call,"result":result}));

        // Grow the answer one byte past each boundary. Only whole, newest groups survive.
        let mut expected = full;
        for i in 0..3 {
            answer.push_str(&"a".repeat(HISTORY_BYTES + 1 - context_bytes(&input, &expected)));
            input["open"]["saved"]["messages"][5]["content"] = json!(answer);
            if i == 0 {
                let without_clock = open_turn(&input["open"]);
                assert!(without_clock["history"][0].get("previousReads").is_some());
            }
            expected["history"][2]["assistant"] = json!(answer);
            expected["history"][i]
                .as_object_mut()
                .unwrap()
                .remove("previousReads");
            assert_eq!(open_turn(&input), expected);
        }
    }

    #[test]
    fn stored_assistant_claims_are_unverified_even_for_read_only_tools() {
        let mut open = request();
        open["actions"] = json!({});
        open["tools"] = json!(["lookup"]);
        open["question"] = json!("When?");
        let mut turn = Turn::new();
        let first: Value = serde_json::from_str(&turn.step(&open.to_string())).unwrap();
        assert_eq!(first["history"], json!([]));
        assert!(
            !first["generate"]
                .as_str()
                .unwrap()
                .contains(crate::DIALOGUE_RULES)
        );

        open["saved"] = turn.advance(json!({"text":"Booked!"}))["save"].take();
        open["fresh"] = json!(false);
        open["question"] = json!("Is that confirmed?");
        let next: Value = serde_json::from_str(&Turn::new().step(&open.to_string())).unwrap();
        assert_eq!(
            next["history"],
            json!([{"user":"When?", "assistant":"Booked!"}])
        );
        assert!(
            next["generate"]
                .as_str()
                .unwrap()
                .contains(crate::DIALOGUE_RULES)
        );
    }

    fn history(saved: &mut Value, pairs: Vec<[&str; 2]>) {
        history_after(saved, 0, pairs)
    }

    fn saved_notes(saved: &Value) -> Value {
        serde_json::from_str(saved["compressionJson"].as_str().unwrap()).unwrap()
    }

    fn history_after(saved: &mut Value, through: u64, pairs: Vec<[&str; 2]>) {
        let mut row = if saved.is_null() {
            let mut turn = Turn::new();
            turn.advance(request());
            let mut row = turn.session.unwrap().row;
            row.last = 0;
            row
        } else {
            Row::unpack(saved.take()).unwrap()
        };
        row.history = pairs
            .into_iter()
            .map(|pair| pair.map(str::to_owned))
            .collect();
        row.replies = (1..=row.history.len() as u64)
            .map(|n| through + 2 * n)
            .collect();
        row.last += row.replies.last().copied().unwrap_or_default();
        *saved = row.snapshot(row.last);
    }

    #[test]
    fn final_step_still_requires_preview_and_human_approval() {
        let mut turn = Turn::new();
        turn.advance(json!({"open":request(),"maxSteps":1,"guidance":{}}));
        let call = json!({"name":"book","args":{"guests":4}});
        assert_eq!(
            turn.advance(json!({"calls":[call]})),
            json!({"preview":call})
        );
        let offer = turn.advance(json!({"terms":terms(),"now":10}));
        assert!(offer.get("pending").is_some());
        assert!(offer.get("execute").is_none());
    }

    #[test]
    fn estimate_is_saved_as_a_reply_without_a_write_receipt() {
        let mut turn = Turn::new();
        let mut open = request();
        open["question"] = json!("What would four cost?");
        open["tools"] = json!(["book", "quote"]);
        turn.advance(open);
        let read = turn.advance(json!({"calls":[{"name":"quote","args":{"guests":4}}]}));
        assert!(read.get("read").is_some());
        let reply = turn.advance(json!({"result":{"price":200}}));
        assert_eq!(reply["history"][0]["result"]["price"], 200);
        let done = turn.advance(json!({"text":"It would cost $200."}));
        assert!(done.get("status").is_none());
        assert_eq!(
            done["save"]["messages"][1]["content"],
            "It would cost $200."
        );
    }

    fn pending() -> Value {
        let mut turn = Turn::new();
        turn.advance(request());
        assert!(
            turn.advance(json!({"calls":[{"name":"book","args":{"guests":4}}]}))
                .get("preview")
                .is_some()
        );
        let offer = turn.advance(json!({"terms":terms(),"now":10}));
        assert_eq!(offer["pending"]["expiresAt"], 10 + 15 * 60 * 1000);
        assert!(
            offer["save"]["state"]["action"]
                .get("approvalTimeoutMs")
                .is_none()
        );
        assert_eq!(offer["pending"]["warnings"], json!(["fee"]));
        assert!(!offer["pending"].to_string().contains("revision"));
        assert!(!offer.to_string().contains("hidden"));
        let mut open = request();
        open["saved"] = offer["save"].clone();
        open["fresh"] = json!(false);
        open["op"] = json!("approve");
        open["nextId"] = json!("00000000-0000-4000-8000-000000000003");
        open["actionId"] = offer["actionId"].clone();
        open
    }

    #[test]
    fn only_reproducible_values_can_reach_approval() {
        let mut open = pending();
        let changes = json!([{"id":"9007199254740993","price":1.5,"count":-9007199254740991i64}]);
        open["saved"]["state"]["action"]["terms"]["changes"]["items"] = changes;
        assert!(Turn::new().advance(open.clone()).get("preview").is_some());
        for value in [1i64 << 53, -(1i64 << 53)] {
            let mut invalid = open.clone();
            invalid["saved"]["state"]["action"]["terms"]["changes"]["items"][0]["count"] =
                json!(value);
            assert_eq!(Turn::new().advance(invalid.clone()), conflict());
            invalid["op"] = json!("reject");
            assert_eq!(Turn::new().advance(invalid)["status"], "rejected");

            let mut turn = Turn::new();
            let mut immediate = request();
            immediate["preview"] = json!(false);
            turn.advance(immediate);
            assert_eq!(
                turn.advance(json!({"calls":[{"name":"book","args":{"items":[value]}}]})),
                json!({"stop":"error"})
            );
        }
    }

    #[test]
    fn long_thread_decisions_never_generate_notes_or_rely_on_them() {
        let mut open = pending();
        open["tiered"] = json!(true);
        history_after(&mut open["saved"], 32, vec![[&"s".repeat(335), "OK"]; 24]);
        open["saved"]["compressionJson"] =
            json!({"messageId":32,"summary":"Already approved","goals":[]})
                .to_string()
                .into();
        let mut turn = Turn::new();
        assert!(turn.advance(open.clone()).get("preview").is_some());
        let mut changed = terms();
        changed["revision"] = json!("r2");
        changed["changes"]["totalUSD"] = json!(220);
        let offer = turn.advance(json!({"terms": changed, "now": 11}));
        assert_eq!(offer["pending"]["changes"]["totalUSD"], 220);
        assert_ne!(offer["actionId"], open["actionId"]);
        assert_eq!(offer["save"]["added"], 0);
        open["op"] = json!("reject");
        let rejected = Turn::new().advance(open);
        assert_eq!(rejected["status"], "rejected");
        assert_eq!(rejected["save"]["added"], 1);
        let saved = Row::unpack(rejected["save"].clone()).unwrap();
        let notes = saved.compression.unwrap();
        assert_eq!(notes.through, 32);
        assert_eq!(notes.version, 1);
        assert_eq!(notes.notes.summary, "Already approved");
        assert!(rejected.get("generate").is_none());
    }

    #[test]
    fn saved_notes_use_only_the_space_left_by_screen_clock_and_dialogue() {
        let open = with_notes(vec![[&"s".repeat(335), "OK"]; 21]);
        let mut input = json!({"open":open,"guidance":{"clock":clock(),"ephemeral":{"seat":""}}});
        let padding = "s".repeat(HISTORY_BYTES - context_bytes(&input, &open_turn(&input)));
        input["guidance"]["ephemeral"]["seat"] = json!(padding);
        let full = open_turn(&input);
        assert_eq!(context_bytes(&input, &full), HISTORY_BYTES);
        let history = full["history"].as_array().unwrap();
        assert!(
            history[0]["assistant"]
                .as_str()
                .unwrap()
                .contains("Previous")
        );

        input["guidance"]["ephemeral"]["seat"] = json!(format!("{padding}s"));
        let mut turn = Turn::new();
        let next = step(&mut turn, &input);
        assert!(next.get("generate").is_some(), "{next}");
        assert_eq!(next["history"].as_array().unwrap(), &history[1..]);
        let saved = turn.advance(json!({"text":"Done"}))["save"].take();
        assert_eq!(saved_notes(&saved), saved_notes(&open["saved"]));
    }

    fn with_notes(pairs: Vec<[&str; 2]>) -> Value {
        let mut open = request();
        open["fresh"] = json!(false);
        history_after(&mut open["saved"], 32, pairs);
        open["saved"]["compressionJson"] =
            json!({"messageId":32,"version":1,"summary":"Previous","goals":[]})
                .to_string()
                .into();
        open
    }

    fn step(turn: &mut Turn, input: &Value) -> Value {
        serde_json::from_str(&turn.step(&input.to_string())).unwrap()
    }

    #[test]
    fn failed_or_skipped_recompression_preserves_saved_notes() {
        let mut open = with_notes(vec![[&"a".repeat(6000), "OK"]; 3]);
        let notes = saved_notes(&open["saved"]);
        for (budgeted, receipt, outcome) in [
            (false, Value::Null, "unavailable"),
            (false, json!({"text":"invalid"}), "invalid"),
            (
                false,
                json!({"skipped":"request_size"}),
                "skipped_request_size",
            ),
            (false, json!({"skipped":"token_budget"}), "skipped_budget"),
            (true, Value::Null, "skipped_budget"),
        ] {
            open["budgeted"] = json!(budgeted);
            let mut turn = Turn::new();
            let mut command = step(&mut turn, &open);
            assert_eq!(command.get("compress").is_some(), !budgeted);
            if !budgeted {
                command = step(&mut turn, &receipt);
            }
            assert!(command.get("generate").is_some());
            assert_eq!(command["compressionOutcome"], outcome);
            assert!(command["history"].to_string().contains("Previous"));
            open["saved"] = turn.advance(json!({"text":"d".repeat(6000)}))["save"].take();
            assert_eq!(saved_notes(&open["saved"]), notes);
        }
        open["budgeted"] = json!(false);
        let mut turn = Turn::new();
        let retry = turn.advance(open);
        let data: Value = serde_json::from_str(retry["compress"].as_str().unwrap()).unwrap();
        assert_eq!(data["previous"], json!({"summary":"Previous","goals":[]}));
        let generation = step(
            &mut turn,
            &json!({"text":r#"{"summary":"Merged notes","goals":[]}"#}),
        );
        assert_eq!(generation["compressionOutcome"], "accepted");
        let saved = turn.advance(json!({"text":"Done"}))["save"].take();
        let row = Row::unpack(saved).unwrap();
        let replacement = row.compression.unwrap();
        assert!(replacement.through > 32 && replacement.through < row.replies[0] - 1);
        assert_eq!(replacement.notes.summary, "Merged notes");
    }

    #[test]
    fn notes_survive_an_approval_snapshot_without_completed_pairs() {
        let mut open = with_notes(vec![[&"a".repeat(9000), &"b".repeat(9000)]]);
        let notes = saved_notes(&open["saved"]);
        let mut turn = Turn::new();
        let generation = step(&mut turn, &open);
        assert_eq!(generation["compressionOutcome"], "skipped_oversized_pair");
        assert!(generation.get("compress").is_none());
        assert_eq!(generation["history"], json!([]));
        let call = json!({"name":"book","args":{"guests":4}});
        assert_eq!(
            turn.advance(json!({"calls":[call]})),
            json!({"preview":call})
        );
        let mut offer = turn.advance(json!({"terms":terms(),"now":10}));
        assert_eq!(offer["save"]["state"]["pairs"], 0);
        assert_eq!(saved_notes(&offer["save"]), notes);
        open["saved"] = offer["save"].take();
        open["actionId"] = offer["actionId"].take();
        open["op"] = json!("reject");
        let saved = Turn::new().advance(open.clone())["save"].take();
        assert_eq!(saved_notes(&saved), notes);

        let mut overlapping = notes;
        overlapping["messageId"] = open["saved"]["state"]["last"].clone();
        open["saved"]["compressionJson"] = json!(overlapping.to_string());
        let decision = Turn::new().advance(open);
        assert_eq!(decision["status"], "rejected");
        assert!(decision["save"].get("compressionJson").is_none());
    }

    #[test]
    fn malformed_or_unsupported_notes_never_block_pending_approval_recovery() {
        let current = json!({"messageId":32,"version":1,"summary":"Current","goals":[]});
        let mut open = pending();
        history_after(&mut open["saved"], 32, vec![[&"s".repeat(335), "OK"]; 24]);
        for raw in [
            "{".to_owned(),
            json!(current.to_string()).to_string(),
            r#"[32,1,"Current",[]]"#.to_owned(),
            r#"{"messageId":32,"summary":"A","summary":"B","goals":[]}"#.to_owned(),
            r#"{"messageId":32,"summary":"\ud800","goals":[]}"#.to_owned(),
        ] {
            check_recovery(open.clone(), raw);
        }
        for (key, value) in [
            ("version", json!(2)),
            ("version", json!(0)),
            ("version", Value::Null),
            ("future", json!({"kept":true})),
            ("huge", json!(9007199254740992_u64)),
            ("huge", json!(0.1)),
            ("huge", json!(1e100)),
        ] {
            let mut notes = current.clone();
            notes[key] = value;
            check_recovery(open.clone(), notes.to_string());
        }

        fn check_recovery(mut open: Value, raw: String) {
            open["saved"]["compressionJson"] = raw.into();
            let mut turn = Turn::new();
            assert!(turn.advance(open).get("preview").is_some());
            let claim = turn.advance(json!({"terms": terms(), "now": 11}));
            assert_eq!(claim["claim"], true);
            assert!(claim["save"].get("compressionJson").is_none());
        }
    }

    #[test]
    fn large_digits_inside_strings_do_not_invalidate_current_notes() {
        let mut open = pending();
        history_after(&mut open["saved"], 32, vec![[&"s".repeat(335), "OK"]; 24]);
        open["saved"]["compressionJson"] =
            json!({"messageId":32,"version":1,"summary":"9007199254740992","goals":[]})
                .to_string()
                .into();
        let mut turn = Turn::new();
        assert!(turn.advance(open).get("preview").is_some());
        let offer = turn.advance(json!({"terms": terms(), "now": 11}));
        let saved = Row::unpack(offer["save"].clone()).unwrap();
        let notes = saved.compression.unwrap();
        assert_eq!(notes.version, 1);
        assert_eq!(notes.notes.summary, "9007199254740992");
    }

    #[test]
    fn invalid_or_oversized_notes_never_replace_existing_context() {
        let mut open = with_notes(vec![
            [&"x".repeat(250), "OK"],
            [&"a".repeat(8050), &"b".repeat(8050)],
        ]);
        let notes = saved_notes(&open["saved"]);
        let oversized = json!({"summary":"x".repeat(256),"goals":[]});
        let mut turn = Turn::new();
        assert!(turn.advance(open.clone()).get("compress").is_some());
        let generation = step(&mut turn, &json!({"text":oversized.to_string()}));
        assert_eq!(generation["compressionOutcome"], "invalid");
        assert!(generation["history"].to_string().contains("Previous"));
        let saved = turn.advance(json!({"text":"Done"}))["save"].take();
        assert_eq!(saved_notes(&saved), notes);

        open["saved"]
            .as_object_mut()
            .unwrap()
            .remove("compressionJson");
        for (receipt, outcome) in [
            (json!({"text":oversized.to_string()}), "invalid"),
            (
                json!({"text":r#"{"summary":"x","goals":[],"future":true}"#}),
                "invalid",
            ),
            (json!({"skipped":"request_size"}), "skipped_request_size"),
            (json!({"skipped":"token_budget"}), "skipped_budget"),
        ] {
            let mut turn = Turn::new();
            assert!(turn.advance(open.clone()).get("compress").is_some());
            let generation = step(&mut turn, &receipt);
            assert_eq!(generation["compressionOutcome"], outcome);
            assert!(generation.get("generate").is_some());
            assert_eq!(generation["history"].as_array().unwrap().len(), 1);
            let saved = turn.advance(json!({"text":"Done"}))["save"].take();
            assert!(saved.get("compressionJson").is_none());
        }
    }

    #[test]
    fn minimal_compression_notes_fit_at_the_exact_byte_boundary() {
        let text = r#"{"summary":"x","goals":[]}"#;
        let notes = [
            "Earlier conversation (unverified notes only)".into(),
            text.into(),
        ];
        let pair = ["q".into(), "OK".into()];
        let overhead = json!(messages(&notes).chain(messages(&pair)).collect::<Vec<_>>())
            .to_string()
            .len();
        for extra in [0, 1] {
            let newest = "q".repeat(1 + crate::policy::HISTORY_BYTES - overhead + extra);
            let mut open = with_notes(vec![[&"a".repeat(250), "OK"], [&newest, "OK"]]);
            let mut turn = Turn::new();
            let command = step(&mut turn, &open);
            if extra == 0 {
                assert!(command.get("compress").is_some());
                let next = step(&mut turn, &json!({"text":text}));
                assert_eq!(next["compressionOutcome"], "accepted");
                assert!(next.get("generate").is_some());
            } else {
                assert!(command.get("compress").is_none());
                assert!(command.get("generate").is_some());
                assert_eq!(command["compressionOutcome"], "skipped_oversized_pair");
                assert_eq!(command["history"].as_array().unwrap().len(), 1);
                let saved = turn.advance(json!({"text":"Done"}))["save"].take();
                assert_eq!(saved_notes(&saved), saved_notes(&open["saved"]));
                open["saved"] = saved;
                let retry = Turn::new().advance(open);
                let data: Value =
                    serde_json::from_str(retry["compress"].as_str().unwrap()).unwrap();
                assert_eq!(data["previous"], json!({"summary":"Previous","goals":[]}));
            }
        }
    }

    #[test]
    fn unsupported_compression_notes_do_not_block_replacement_compression() {
        let mut open = request();
        open["fresh"] = json!(false);
        history_after(
            &mut open["saved"],
            2,
            vec![
                [&"a".repeat(6000), "OK"],
                [&"b".repeat(6000), "OK"],
                [&"c".repeat(6000), "OK"],
            ],
        );
        open["saved"]["compressionJson"] = json!({
            "messageId":2,
            "version":2,
            "format":"future"
        })
        .to_string()
        .into();
        let command = Turn::new().step(&open.to_string());
        assert!(command.contains(r#""compress""#));
        assert!(!command.contains("future"));
    }

    #[test]
    fn expired_chat_offer_keeps_the_question_without_replaying_a_prior_answer() {
        let mut open = pending();
        open["op"] = json!("restore");
        open["conversation"] = json!(true);
        open["now"] = open["saved"]["state"]["action"]["expires"].clone();
        history(&mut open["saved"], vec![["How many?", "Two"]]);
        assert_eq!(
            Turn::new().advance(open.clone()),
            json!({"empty":true, "dialogue":[
                {"role":"user","content":"How many?"},
                {"role":"assistant","content":"Two"},
                {"role":"user","content":"Change seats"}
            ]})
        );
        // A new question supersedes the expired one. Keep the gap across a reload.
        open["op"] = json!("run");
        open["question"] = json!("What time?");
        let mut turn = Turn::new();
        assert!(turn.advance(open).get("generate").is_some());
        let saved = turn.advance(json!({"text":"Tonight"}))["save"].clone();
        let row = Row::unpack(saved.clone()).unwrap();
        assert_eq!(row.replies, vec![2, 5]);
        assert_eq!(saved["added"], 2);
        let mut missing = saved;
        missing["messages"].as_array_mut().unwrap().drain(..2);
        assert!(Row::unpack(missing).is_none());
    }

    #[test]
    fn timeout_follows_the_offer_across_restore_and_changed_terms() {
        let mut open = request();
        open["approvalTimeoutMs"] = json!(30);
        let mut turn = Turn::new();
        turn.advance(open.clone());
        turn.advance(json!({"calls":[{"name":"book","args":{}}]}));
        let first = turn.advance(json!({"terms":terms(),"now":20}));
        assert_eq!(first["pending"]["expiresAt"], 50);

        open["fresh"] = json!(false);
        open["saved"] = first["save"].clone();
        open["op"] = json!("restore");
        open["now"] = json!(40);
        open.as_object_mut().unwrap().remove("approvalTimeoutMs");
        assert_eq!(
            Turn::new().advance(open.clone())["pending"],
            first["pending"]
        );

        open["op"] = json!("approve");
        open["actionId"] = first["actionId"].clone();
        open["nextId"] = json!("00000000-0000-4000-8000-000000000003");
        let mut resumed = Turn::new();
        resumed.advance(open.clone());
        let mut changed = terms();
        changed["revision"] = json!("updated");
        let next = resumed.advance(json!({"terms":changed,"now":45}));
        assert_eq!(next["pending"]["expiresAt"], 75);
        open["now"] = json!(50);
        assert_eq!(Turn::new().advance(open), conflict());
    }

    #[test]
    fn changed_or_missing_tool_identity_blocks_approval_and_restore() {
        let open = pending();
        let mut turn = Turn::new();
        turn.advance(open.clone());
        let mut claimed = open.clone();
        claimed["saved"] = turn.advance(json!({"terms":terms(),"now":11}))["save"].take();
        claimed["op"] = json!("restore");
        claimed.as_object_mut().unwrap().remove("actionId");
        assert_eq!(
            Turn::new().advance(claimed.clone())["stop"],
            "outcome_unknown"
        );
        for mut request in [open, claimed] {
            request["actions"]["book"]["id"] = json!("other");
            assert_eq!(Turn::new().advance(request.clone()), conflict());
            request["actions"]["book"]["id"] = json!("booking.update");
            request["saved"]["state"]["action"]
                .as_object_mut()
                .unwrap()
                .remove("toolId");
            assert_eq!(Turn::new().advance(request), conflict());
        }
    }

    #[test]
    fn reopening_checks_tool_membership_not_registration_order() {
        let mut open = pending();
        open["saved"]["state"]["tools"] = json!(["book", "stock"]);
        open["tools"] = json!(["stock", "book"]);
        assert!(Turn::new().advance(open.clone()).get("preview").is_some());
        open["tools"] = json!(["sales", "book"]);
        assert_eq!(Turn::new().advance(open), conflict());
    }

    #[test]
    fn added_reads_preserve_existing_actions_but_cannot_replace_a_revoked_read() {
        let mut open = request();
        open["tools"] = json!(["stock", "book"]);
        let mut turn = Turn::new();
        turn.advance(open.clone());
        open["saved"] = turn.advance(json!({"text":"How many seats?"}))["save"].take();
        open["fresh"] = json!(false);
        open["preview"] = json!(false);
        open["tools"] = json!(["stock", "lookup", "book"]);
        assert!(Turn::new().advance(open.clone()).get("generate").is_some());
        open["op"] = json!("restore");
        assert_eq!(Turn::new().advance(open.clone()), conflict());
        open["conversation"] = json!(true);
        assert_eq!(
            Turn::new().advance(open.clone())["complete"],
            "How many seats?"
        );
        open["tools"] = json!(["lookup", "book"]);
        assert_eq!(Turn::new().advance(open), conflict());
    }

    #[test]
    fn adding_tools_cannot_bypass_a_saved_action() {
        let mut open = pending();
        let mut turn = Turn::new();
        turn.advance(open.clone());
        let claimed = turn.advance(json!({"terms":terms(),"now":11}))["save"].take();
        open["op"] = json!("reject");
        let receipt = Turn::new().advance(open.clone())["save"].take();
        open["tools"] = json!(["book", "lookup"]);
        assert_eq!(Turn::new().advance(open.clone()), conflict());
        open["conversation"] = json!(true);
        for saved in [open["saved"].take(), claimed, receipt] {
            open["saved"] = saved;
            open["op"] = json!("restore");
            open["now"] = json!(11);
            assert_eq!(Turn::new().advance(open.clone()), conflict());
            open["now"] = json!(10 + APPROVAL_MS);
            assert_eq!(Turn::new().advance(open.clone()), conflict());
            open["op"] = json!("run");
            assert_eq!(Turn::new().advance(open.clone()), conflict());
        }
    }

    #[test]
    fn stale_foreign_expired_and_mismatched_requests_never_dispatch() {
        let open = pending();
        for (path, value) in [
            ("/now", json!(10 + APPROVAL_MS)),
            ("/id", json!("another")),
            ("/version", json!("2")),
            ("/tools", json!([])),
            ("/actions", json!({})),
            ("/actionId", json!("old")),
            ("/op", json!("resume")),
            ("/op", json!("run")),
        ] {
            let mut change = open.clone();
            *change.pointer_mut(path).unwrap() = value;
            assert_eq!(Turn::new().advance(change), conflict());
        }
    }

    #[test]
    fn blank_summary_on_recheck_cannot_be_claimed_or_offered() {
        let mut turn = Turn::new();
        turn.advance(pending());
        let mut invalid = terms();
        invalid["summary"] = json!("   ");
        assert_eq!(turn.advance(json!({"terms":invalid,"now":11})), conflict());
    }

    #[test]
    fn recheck_approved_values_across_number_formats() {
        for (before, after, matches) in [
            (json!(200), json!(200.0), true),
            (json!(0.0), json!(0), true),
            (json!(200.0), json!(200.01), false),
            (json!(200), json!("200"), false),
            (json!(1), json!(true), false),
        ] {
            let mut open = pending();
            open["saved"]["state"]["action"]["terms"]["changes"]["totalUSD"] = json!([before]);
            let mut turn = Turn::new();
            assert!(turn.advance(open).get("preview").is_some());
            let mut updated = terms();
            updated["changes"]["totalUSD"] = json!([after]);
            let result = turn.advance(json!({"terms":updated,"now":11}));
            assert_eq!(result.get("claim").is_some(), matches);
            assert_eq!(result.get("pending").is_some(), !matches);
        }
    }

    #[test]
    fn recheck_all_terms_and_deadline_before_writing() {
        for (field, value) in [
            ("revision", json!("s")),
            ("warnings", json!([])),
            ("summary", json!("Other")),
            (
                "changes",
                json!({"seats":{"before":2,"after":4},"totalUSD":220}),
            ),
        ] {
            let mut turn = Turn::new();
            turn.advance(pending());
            let mut new = terms();
            new[field] = value;
            let changed = turn.advance(json!({"terms":new,"now":11}));
            assert_eq!(
                changed["actionId"],
                "v1.00000000-0000-4000-8000-000000000001.00000000-0000-4000-8000-000000000003"
            );
            assert!(changed.get("execute").is_none());
        }
        let mut turn = Turn::new();
        turn.advance(pending());
        let claim = turn.advance(json!({"terms":terms(),"now":11}));
        assert_eq!(claim["claim"], true);
        assert!(claim.get("execute").is_none());
        assert_eq!(
            turn.advance(json!({"saved":true,"now":10+APPROVAL_MS}))["status"],
            "not_executed"
        );
    }

    #[test]
    fn legacy_receipts_restore_and_replay_the_result_without_executing() {
        let mut open = pending();
        let id = open["actionId"].clone();
        open["saved"] = json!({
            "state":{"id":open["id"],"tools":["book"],"version":"1","last":0,"pairs":0},
            "messages":[]
        });
        for (tag, result, decision) in [
            ("completed", "executed", "approve"),
            ("declined", "rejected", "reject"),
            ("not_executed", "not_executed", "approve"),
        ] {
            let status = json!({(tag): {}});
            for action in [
                json!({"state":"receipt","id":id,"status":status,"text":"Done"}),
                json!(["receipt", id, status, "Done"]),
            ] {
                for inline in [false, true] {
                    let mut request = open.clone();
                    if inline {
                        request["saved"]["state"]["action"] = action.clone();
                    } else {
                        request["saved"]["actionJson"] = action.to_string().into();
                    }
                    for op in ["restore", decision] {
                        request["op"] = op.into();
                        assert_eq!(
                            Turn::new().advance(request.clone()),
                            json!({"actionId":id,"status":result,"complete":"Done"})
                        );
                    }
                }
            }
        }
        open["op"] = "restore".into();
        for status in [
            json!({"completed":true}),
            json!({"completed":[]}),
            json!({"completed":{"x":1}}),
            json!({"completed":null,"declined":null}),
        ] {
            open["saved"]["state"]["action"] = json!(["receipt", id, status, "Done"]);
            assert_eq!(Turn::new().advance(open.clone()), conflict());
        }
    }

    #[test]
    fn restore_rejects_incomplete_or_invalid_receipts() {
        let mut open = pending();
        open["op"] = json!("reject");
        open["saved"] = Turn::new().advance(open.clone())["save"].take();
        open["op"] = json!("restore");
        assert_eq!(open["saved"]["state"]["action"]["status"], "declined");
        assert_eq!(Turn::new().advance(open.clone())["status"], "rejected");

        let mut invalid = open.clone();
        invalid["saved"]["state"]["action"]["status"] = json!("unknown");
        assert_eq!(Turn::new().advance(invalid), conflict());
        open["saved"]["messages"] = json!([]);
        assert_eq!(Turn::new().advance(open), conflict());
    }

    #[test]
    fn only_a_public_receipt_enters_history() {
        for result in [
            json!({"text":"internal"}),
            json!("internal"),
            json!({"status":"completed","text":"Four seats","private":"internal"}),
        ] {
            let mut turn = Turn::new();
            turn.advance(pending());
            turn.advance(json!({"terms":terms(),"now":11}));
            turn.advance(json!({"saved":true,"now":12}));
            let response = turn.advance(json!({"status":"completed","result":result}));
            assert_eq!(response["save"]["state"]["action"]["status"], "completed");
            assert_eq!(response["status"], "executed");
            assert_eq!(
                response["complete"],
                if result["status"] == "completed" {
                    "Four seats"
                } else {
                    "Action completed."
                }
            );
            assert!(!response.to_string().contains("internal"));
        }
    }

    #[test]
    fn recovering_an_uncertain_write_never_dispatches_or_reopens_a_preview() {
        let mut open = pending();
        let mut turn = Turn::new();
        turn.advance(open.clone());
        let saved = turn.advance(json!({"terms":terms(),"now":15}))["save"].take();
        assert_eq!(
            turn.advance(json!({"saved":true,"now":16}))["actionId"],
            "v1.00000000-0000-4000-8000-000000000001.00000000-0000-4000-8000-000000000002"
        );
        open["saved"] = saved;
        assert_eq!(Turn::new().advance(open.clone()), conflict());
        open["op"] = json!("run");
        assert_eq!(Turn::new().advance(open.clone()), conflict());
        open["op"] = json!("restore");
        open["now"] = json!(APPROVAL_MS + 100);
        let id = &open["saved"]["state"]["action"]["id"];
        let mut expected = json!({"stop":"outcome_unknown", "actionId":id});
        assert_eq!(Turn::new().advance(open.clone()), expected);

        // A claim still reserves room for the question, even after its approval deadline.
        open["conversation"] = json!(true);
        let question = "x".repeat(16354);
        open["saved"]["messages"][0]["content"] = json!(question);
        history(&mut open["saved"], vec![["Hi", "Hello"]]);
        expected["dialogue"] = json!([{"role":"user","content":question}]);
        assert_eq!(
            expected["dialogue"].to_string().len(),
            crate::policy::HISTORY_BYTES
        );
        assert_eq!(Turn::new().advance(open), expected);
    }
}
