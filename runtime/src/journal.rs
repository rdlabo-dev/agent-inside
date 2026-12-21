use super::{Call, Journal, Kind, Phase, Turn, has_text};
use serde_json::{Value, json};

pub(super) struct Operation {
    pub id: String,
    pub question: String,
}

impl Operation {
    fn record(&self, state: &str) -> Value {
        json!({"operation":self.id,"question":self.question,"state":state})
    }
}

pub(super) fn valid_preview(value: &Value) -> bool {
    crate::interrupt::valid_preview(value, true, value.to_string().len())
}

impl Turn {
    #[cfg(any(test, all(not(target_arch = "wasm32"), feature = "python")))]
    // A direct call already has a target. Enter the same journal and approval
    // phases as a reviewed action without manufacturing a model receipt.
    pub(super) fn begin_direct(
        &mut self,
        operation: String,
        call: &str,
        saved: &str,
    ) -> Result<String, &'static str> {
        const INVALID: &str = "invalid action";
        let call: Call = serde_json::from_str(call).map_err(|_| INVALID)?;
        if !matches!(self.phase, Phase::Start)
            || !self.catalog.iter().any(|tool| {
                tool.kind == Kind::Action
                    && tool.name == call.name
                    && tool.contract_version.is_some()
                    && tool.accepts(&call.args)
            })
        {
            return Err(INVALID);
        }
        let journal = Journal {
            question: format!("tools/call {}", call.name),
            saved: serde_json::from_str(saved).map_err(|_| INVALID)?,
        };
        self.bind(operation, &journal)?;
        let next = if journal.saved.is_null() {
            self.preview_or_approve(call)
        } else if journal.saved["call"] == json!(call) {
            self.recover(journal)
        } else {
            self.phase = Phase::End;
            json!({"stop":"thread_conflict"})
        };
        Ok(next.to_string())
    }

    pub(super) fn tool(&self, call: &Call) -> &super::Tool {
        self.catalog
            .iter()
            .find(|t| t.name == call.name)
            .expect("validated call")
    }

    pub(super) fn preview_or_approve(&mut self, call: Call) -> Value {
        if self.operation.is_none() {
            return self.approval_request(call);
        }
        let request = json!({"preview":call});
        self.phase = Phase::Preview(call);
        request
    }

    pub(super) fn approval_request(&mut self, call: Call) -> Value {
        let mut request = json!({"approve":call});
        if self.operation.is_some() {
            request["pending"] = self.record(&call, "pending");
        }
        self.phase = Phase::Approve(call);
        request
    }

    // A versioned approval is bound to the exact pending record. The host
    // rechecks permission and expiry and atomically claims against that revision.
    pub(super) fn matches_receipt(&self, call: &Call, input: &Value, state: &str) -> bool {
        if self.operation.is_none() {
            return input == true;
        }
        let field = if state == "pending" {
            "approved"
        } else {
            "claimed"
        };
        input[field] == self.record(call, state)
            && input["authorized"] == true
            && input["valid"] == true
            && self
                .preview
                .as_ref()
                .is_some_and(|diff| input["revision"] == diff["revision"])
    }

    pub(super) fn record(&self, call: &Call, state: &str) -> Value {
        match &self.operation {
            Some(op) => {
                let mut record = op.record(state);
                record["call"] = json!(call);
                if let Some(version) = &self.tool(call).contract_version {
                    record["contractVersion"] = json!(version);
                }
                if let Some(diff) = &self.preview {
                    record["previewResult"] = diff.clone();
                }
                record
            }
            None => json!(call),
        }
    }

    pub(super) fn recover(&mut self, journal: Journal) -> Value {
        self.phase = Phase::End;
        let saved = journal.saved;
        let conflict = json!({"stop":"thread_conflict"});
        if let Some(op) = &self.operation
            && saved == op.record("cancelled")
        {
            return json!({"stop":"cancelled"});
        }
        if saved["question"] != journal.question || !saved["call"].is_object() {
            return conflict;
        }
        let Ok(call) = serde_json::from_value::<Call>(saved["call"].clone()) else {
            return conflict;
        };
        let Some(tool) = self.catalog.iter().find(|tool| {
            tool.kind == Kind::Action && tool.name == call.name && tool.accepts(&call.args)
        }) else {
            return conflict;
        };
        if self.operation.is_none()
            || tool.contract_version.is_none()
            || !valid_preview(&saved["previewResult"])
        {
            return conflict;
        }
        self.preview = Some(saved["previewResult"].clone());
        let Some(state) = saved["state"].as_str() else {
            return conflict;
        };
        if saved != self.record(&call, state) {
            return conflict;
        }
        match state {
            "cancelled" => json!({"stop":"cancelled"}),
            "pending" => self.preview_or_approve(call),
            // A claimed operation can only be reconciled against a business receipt.
            "claimed" => {
                self.phase = Phase::Reconcile;
                json!({"reconcile":call})
            }
            _ => conflict,
        }
    }

    pub(super) fn bind(&mut self, id: String, journal: &Journal) -> Result<(), &'static str> {
        if !matches!(self.phase, Phase::Start)
            || self
                .catalog
                .iter()
                .any(|tool| tool.kind == Kind::Action && tool.contract_version.is_none())
            || !has_text(&id)
            || !has_text(&journal.question)
        {
            return Err("invalid operation");
        }
        self.operation = Some(Operation {
            id,
            question: journal.question.clone(),
        });
        Ok(())
    }
}
