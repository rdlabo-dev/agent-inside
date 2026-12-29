use inside_turn_derive::{FromValue, ToValue};
use serde::{Deserialize, Serialize};
use serde_json::Value;
#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::wasm_bindgen;

pub(super) struct ChatFields;

// Host-provided input for one turn only. Never part of a saved Session.
#[derive(Default, FromValue, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Guidance {
    #[serde(skip_serializing)]
    pub(super) instructions: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) clock: Option<Clock>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) ephemeral: Option<serde_json::Map<String, Value>>,
}

#[derive(FromValue, Serialize)]
pub(super) struct Clock {
    pub(super) zone: String,
    pub(super) local: String,
    pub(super) weekday: String,
}

#[derive(Clone, Copy, Deserialize, Serialize, ToValue)]
#[serde(rename_all = "lowercase")]
pub(super) enum Tier {
    Routine,
    Reasoning,
    Advanced,
}

#[derive(Deserialize)]
pub(super) struct Classification {
    pub(super) tier: Tier,
    pub(super) confidence: f64,
}

#[derive(Clone, Copy, ToValue)]
#[serde(rename_all = "snake_case")]
pub(super) enum ClassificationOutcome {
    Selected,
    BelowThreshold,
    Invalid,
}

#[derive(Clone, Copy, ToValue)]
pub(super) struct RoutingOutcome {
    pub(super) classification: ClassificationOutcome,
    pub(super) tier: Tier,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) confidence: Option<f64>,
}

#[derive(Clone, Copy, ToValue)]
#[serde(rename_all = "snake_case")]
pub(super) enum CompressionOutcome {
    Accepted,
    Invalid,
    Unavailable,
    SkippedBudget,
    SkippedRequestSize,
    SkippedOversizedPair,
}

pub(super) enum Phase {
    Classify,
    Compress {
        through: u64,
    },
    Start,
    Generate,
    AnswerOnly,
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
    pub(super) tier: Option<Tier>,
    pub(super) guidance: Guidance,
    pub(super) dialogue_budget: usize,
    pub(super) has_files: bool,
    pub(super) structured: bool,
    pub(super) session: Option<Session>,
    pub(super) remaining: u8,
    pub(super) history: Vec<Value>,
    pub(super) queued: std::collections::VecDeque<(usize, Value)>,
    pub(super) pending_routing: Option<RoutingOutcome>,
    pub(super) pending_compression: Option<CompressionOutcome>,
}

#[derive(ToValue, FromValue)]
pub(super) struct Terms {
    pub(super) revision: String,
    pub(super) summary: String,
    pub(super) changes: serde_json::Map<String, Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) warnings: Option<Vec<String>>,
}

#[derive(Clone, Copy, PartialEq, ToValue, FromValue)]
#[serde(rename_all = "snake_case")]
pub(super) enum Status {
    Completed,
    Declined,
    NotExecuted,
}

#[derive(ToValue, FromValue)]
#[serde(tag = "state", rename_all = "snake_case", deny_unknown_fields)]
pub(super) enum Action {
    Pending {
        #[serde(rename = "toolId")]
        tool_id: String,
        id: String,
        #[serde(skip)]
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
        #[serde(skip)]
        question: String,
        name: String,
    },
    Receipt {
        id: String,
        status: Status,
        #[serde(skip_serializing_if = "Option::is_none")]
        text: Option<String>,
    },
}

#[derive(ToValue, FromValue)]
#[serde(deny_unknown_fields)]
pub(super) struct Row {
    pub(super) id: String,
    pub(super) tools: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) version: Option<String>,
    pub(super) last: u64,
    // Only the latest completed reply can be restored against an output schema.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(super) structured: bool,
    #[serde(skip)]
    pub(super) replies: Vec<u64>,
    #[serde(skip)]
    pub(super) history: Vec<[String; 2]>,
    #[serde(skip)]
    pub(super) action: Option<Action>,
    #[serde(skip)]
    pub(super) compression: Option<Compression>,
}

#[derive(Serialize, ToValue, FromValue)]
#[serde(deny_unknown_fields)]
pub(super) struct Notes {
    pub(super) summary: String,
    pub(super) goals: Vec<Goal>,
}

#[derive(Serialize, ToValue, FromValue)]
#[serde(deny_unknown_fields)]
pub(super) struct Goal {
    pub(super) goal: String,
    pub(super) constraints: Vec<String>,
}

// Read the flat storage format directly. Flattening on input would buffer
// every note field before decoding it a second time.
#[derive(FromValue)]
#[serde(deny_unknown_fields)]
pub(super) struct StoredNotes {
    #[serde(rename = "messageId")]
    pub(super) through: u64,
    #[serde(default = "super::policy::legacy_version")]
    pub(super) version: u8,
    pub(super) summary: String,
    pub(super) goals: Vec<Goal>,
}

#[derive(Serialize)]
pub(super) struct Compression {
    // ID of the last assistant message covered by the notes.
    #[serde(rename = "messageId")]
    pub(super) through: u64,
    pub(super) version: u8,
    #[serde(flatten)]
    pub(super) notes: Notes,
}

#[derive(FromValue)]
pub(super) struct ActionSpec {
    pub(super) id: String,
}

pub(super) struct Reads {
    pub(super) allowed: serde_json::Map<String, Value>,
    pub(super) previous: Vec<(u64, Vec<Value>)>,
}

pub(super) struct Session {
    pub(super) reads: Option<Reads>,
    pub(super) saved_through: u64,
    pub(super) immediate: bool,
    pub(super) row: Row,
    pub(super) question: String,
    pub(super) actions: std::collections::BTreeMap<String, ActionSpec>,
    pub(super) next_id: String,
    pub(super) approval_timeout_ms: Option<std::num::NonZeroU64>,
}

#[derive(Serialize)]
pub(super) struct CatalogEntry {
    pub(super) description: String,
    pub(super) name: String,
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

pub(super) trait FromValue: Sized {
    fn from_value(value: Option<Value>) -> Option<Self>;
}

pub(super) trait JsonText {
    fn encoded(&self) -> String;
}

pub(super) trait ToValue {
    fn to_value(&self) -> Value;
}
