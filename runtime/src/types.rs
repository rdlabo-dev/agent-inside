use serde::{Deserialize, Serialize};
use serde_json::Value;
#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::wasm_bindgen;

pub(super) struct ChatFields;

// Host-provided input for one turn only. Never part of a saved Session.
#[derive(Default, serde::Deserialize)]
pub(super) struct Guidance {
    pub(super) instructions: Option<String>,
    pub(super) ephemeral: Option<serde_json::Map<String, Value>>,
    pub(super) prior: Option<Vec<[String; 2]>>,
}

pub(super) enum Phase {
    Answer {
        text: String,
        repaired: bool,
    },
    Compress {
        covered: usize,
    },
    Start,
    Generate,
    AnswerOnly,
    Review(Value),
    Read(Value),
    Preview(Value),
    Claim {
        call: Value,
        revision: Option<String>,
        expires: u64,
    },
    Outcome,
    Done,
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
#[cfg_attr(all(feature = "python", not(target_arch = "wasm32")), pyo3::pyclass)]
pub struct Turn {
    pub(super) phase: Phase,
    pub(super) guidance: Guidance,
    pub(super) session: Option<Session>,
    pub(super) remaining: u8,
    pub(super) rejected: Vec<Value>,
    pub(super) history: Vec<Value>,
}

#[derive(Serialize, Deserialize, PartialEq)]
pub(super) struct Terms {
    pub(super) revision: String,
    pub(super) summary: String,
    pub(super) changes: serde_json::Map<String, Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) warnings: Option<Vec<String>>,
}

#[derive(Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(super) enum Status {
    Completed,
    Declined,
    NotExecuted,
}

#[derive(Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "snake_case", deny_unknown_fields)]
pub(super) enum Action {
    Pending {
        #[serde(rename = "toolId")]
        tool_id: String,
        id: String,
        question: String,
        call: Value,
        terms: Terms,
        #[serde(rename = "approvalTimeoutMs", skip_serializing_if = "Option::is_none")]
        approval_timeout_ms: Option<std::num::NonZeroU64>,
        expires: u64,
    },
    Claimed {
        #[serde(rename = "toolId")]
        tool_id: String,
        id: String,
        question: String,
        name: String,
    },
    Receipt {
        id: String,
        status: Status,
    },
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Row {
    pub(super) id: String,
    pub(super) tools: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) version: Option<String>,
    pub(super) history: Vec<[String; 2]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) action: Option<Action>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) compression: Option<Compression>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Notes {
    pub(super) summary: String,
    pub(super) goals: Vec<Goal>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Goal {
    pub(super) goal: String,
    pub(super) constraints: Vec<String>,
}

#[derive(Serialize, Deserialize)]
pub(super) struct Compression {
    // Number of original pairs still available to restore but already summarized.
    pub(super) covered: usize,
    pub(super) notes: Value,
}

#[derive(Deserialize)]
pub(super) struct ActionSpec {
    pub(super) id: String,
}

pub(super) struct Session {
    pub(super) immediate: bool,
    pub(super) row: Row,
    pub(super) question: String,
    pub(super) actions: std::collections::BTreeMap<String, ActionSpec>,
    pub(super) next_id: String,
    pub(super) approval_timeout_ms: Option<std::num::NonZeroU64>,
}

#[derive(Deserialize)]
pub(super) struct Tool {
    pub(super) name: String,
    pub(super) description: Option<String>,
    #[serde(default)]
    pub(super) action: bool,
}

#[cfg(all(feature = "native", not(target_arch = "wasm32")))]
#[derive(Default)]
pub(super) struct Handle {
    pub(super) turn: Turn,
    pub(super) output: std::ffi::CString,
}
