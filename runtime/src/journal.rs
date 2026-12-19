use super::{Call, Journal, Kind, Phase, Turn, has_text};
use serde_json::{Value, json};

pub(super) struct Operation {
    pub id: String,
    pub question: String,
    budget_scope: Option<String>,
}

impl Operation {
    fn record(&self, state: &str) -> Value {
        let mut record = json!({"operation":self.id,"question":self.question,"state":state});
        if let Some(scope) = &self.budget_scope {
            record["budgetScope"] = json!(scope);
        }
        record
    }
}

pub(super) fn valid_preview(value: &Value) -> bool {
    crate::interrupt::valid_preview(value, true, value.to_string().len())
}

impl Turn {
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
        if let Some(diff) = &self.preview {
            request["pending"] = self.record(&call, "pending");
            request["previewResult"] = diff.clone();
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
        if state == "cancelled" {
            return json!({"stop":"cancelled"});
        }
        // A claimed operation can only be reconciled against a business receipt.
        match super::policy::recover(state, false) {
            "approve" if self.usage.exhausted() => json!({"stop":"budget_exceeded"}),
            "approve" => self.preview_or_approve(call),
            "reconcile" => {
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
            || journal
                .budget_scope
                .as_deref()
                .is_some_and(|s| !has_text(s))
        {
            return Err("invalid operation");
        }
        self.operation = Some(Operation {
            id,
            question: journal.question.clone(),
            budget_scope: journal.budget_scope.clone(),
        });
        Ok(())
    }
}
