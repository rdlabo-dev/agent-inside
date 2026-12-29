// Only the strategy below knows the model's output format. The thread owns
// retention and the bindings see a single tool-free text request.
use super::policy;
use super::{Phase, Turn};
use crate::json::object;
use crate::types::{
    Action, Compression, CompressionOutcome, FromValue, JsonText, Notes, Row, StoredNotes, ToValue,
};
use serde_json::Value;

impl From<StoredNotes> for Compression {
    fn from(stored: StoredNotes) -> Self {
        Self {
            through: stored.through,
            version: stored.version,
            notes: Notes {
                summary: stored.summary,
                goals: stored.goals,
            },
        }
    }
}

// Both note formats reject duplicate fields. Check the original spelling,
// including escaped keys, before a JSON object can collapse two fields.
fn read_notes<T: FromValue>(text: &str) -> Option<T> {
    if !super::model_json::valid(text, false) {
        return None;
    }
    T::from_value(serde_json::from_str(text).ok())
}

impl Compression {
    pub(super) fn restore(text: &str) -> Option<Self> {
        // Stored notes always have named fields, even for older versions.
        if !text.trim_start().starts_with('{') {
            return None;
        }
        read_notes::<StoredNotes>(text).map(Self::from)
    }

    pub(super) fn parse(text: &str, through: u64) -> Option<Self> {
        if text.len() > policy::MAX_RESPONSE_BYTES {
            return None;
        }
        Some(Self {
            through,
            version: policy::COMPRESSION_FORMAT_VERSION,
            notes: read_notes(policy::strip_json_fence(text))?,
        })
        .filter(Self::valid)
    }

    pub(super) fn valid(&self) -> bool {
        let short = |s: &String| !s.trim().is_empty() && s.len() <= policy::MAX_TEXT_BYTES;
        let n = &self.notes;
        n.summary.len() <= policy::MAX_SUMMARY_BYTES
            && n.goals.len() <= policy::MAX_GOALS
            && (!n.summary.trim().is_empty() || !n.goals.is_empty())
            && n.goals.iter().all(|g| {
                short(&g.goal)
                    && g.constraints.len() <= policy::MAX_CONSTRAINTS
                    && g.constraints.iter().all(short)
            })
            && self.notes.to_value().encoded().len() <= policy::MAX_NOTES_BYTES
    }
}

// Count each restored JSON message with its separator. The opening bracket
// replaces the first separator, leaving one byte for the closing bracket.
fn pair_bytes(pair: &[String; 2]) -> usize {
    super::thread::messages(pair)
        .map(|m| m.encoded().len() + 1)
        .sum()
}

fn retained_start(history: &[[String; 2]], budget: usize) -> usize {
    let mut size = 1;
    for (index, pair) in history.iter().enumerate().rev() {
        size += pair_bytes(pair);
        if size > budget {
            return index + 1;
        }
    }
    0
}

impl Notes {
    fn pair(&self) -> [String; 2] {
        [
            "Earlier conversation (unverified notes only)".into(),
            self.to_value().encoded(),
        ]
    }

    fn bytes(&self) -> usize {
        pair_bytes(&self.pair())
    }
}

impl Row {
    pub(super) fn notes(&self) -> Option<[String; 2]> {
        let pair = self.compression.as_ref()?.notes.pair();
        self.fits_from(0, pair_bytes(&pair)).then_some(pair)
    }

    fn fits_from(&self, start: usize, notes_bytes: usize) -> bool {
        retained_start(
            &self.history[start..],
            policy::HISTORY_BYTES.saturating_sub(notes_bytes),
        ) == 0
    }

    // Trim for restore or model input only. Never trim newly produced messages
    // before a storage adapter has had the chance to archive them.
    pub(super) fn trim(&mut self) {
        let mut budget = policy::HISTORY_BYTES;
        if let Some(Action::Pending { question, .. } | Action::Claimed { question, .. }) =
            &mut self.action
            && !question.is_empty()
        {
            // Reserve the newest question first. If it alone cannot fit, omit it from restore only.
            budget =
                budget.saturating_sub(super::thread::user_message(question).encoded().len() + 1);
            if budget == 0 {
                question.clear();
            }
        }
        let mut count = retained_start(&self.history, budget);
        if count > 0
            && count == self.history.len()
            && matches!(self.action, Some(Action::Receipt { .. }))
        {
            count -= 1;
            self.history[count][0].clear();
        }
        if let Some(c) = &self.compression {
            let covered = self.replies.partition_point(|&id| id <= c.through);
            count = count.max(covered);
        }
        self.history.drain(..count);
        self.replies.drain(..count);
    }
}

impl Turn {
    pub(super) fn begin_question(&mut self, budgeted: bool) -> Value {
        let row = &mut self.session.as_mut().unwrap().row;
        let notes_bytes = row.compression.as_ref().map_or(0, |c| c.notes.bytes());
        if !row.fits_from(0, notes_bytes) {
            let recent = &row.history;
            if budgeted {
                self.pending_compression = Some(CompressionOutcome::SkippedBudget);
            } else if recent.len() < 2
                || !row.fits_from(
                    recent.len() - 1,
                    Notes {
                        summary: "x".into(),
                        goals: Vec::new(),
                    }
                    .bytes(),
                )
            {
                self.pending_compression = Some(CompressionOutcome::SkippedOversizedPair);
            } else {
                let end = retained_start(recent, policy::RETAIN_BYTES).clamp(1, recent.len() - 1);
                let through = row.replies[end - 1];
                let data = object!({
                    "previous": row.compression.as_ref().map(|c| c.notes.to_value()),
                    "dialogue": &recent[..end],
                });
                self.phase = Phase::Compress { through };
                let mut command = object!({
                    "compress": data.encoded(),
                    "generate": policy::compression_instructions(),
                    "answerOnly": true,
                    "history": Value::Array(Vec::new()),
                });
                if self.tier.is_some() {
                    command["tier"] = super::types::Tier::Routine.to_value();
                }
                return command;
            }
            // Loaded notes already precede every retained message. Only oversized
            // history needs another pass when compression was skipped.
            row.trim();
        }
        self.first_generation()
    }

    pub(super) fn compressed(&mut self, input: Value, through: u64) -> Value {
        let row = &mut self.session.as_mut().unwrap().row;
        let notes = input["text"]
            .as_str()
            .filter(|_| input.get("calls").is_none())
            .and_then(|text| Compression::parse(text, through))
            .filter(|c| {
                let covered = row.replies.partition_point(|&id| id <= c.through);
                row.fits_from(covered, c.notes.bytes())
            });
        let outcome = if let Some(notes) = notes {
            row.compression = Some(notes);
            CompressionOutcome::Accepted
        } else if input["skipped"] == super::REQUEST_SIZE {
            CompressionOutcome::SkippedRequestSize
        } else if input["skipped"] == "token_budget" {
            CompressionOutcome::SkippedBudget
        } else if input.is_null() {
            CompressionOutcome::Unavailable
        } else {
            CompressionOutcome::Invalid
        };
        row.trim();
        self.pending_compression = Some(outcome);
        self.first_generation()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn duplicate_note_fields_are_rejected_before_decoding() {
        let duplicate =
            r#"{"summary":"s","goals":[{"goal":"x","g\u006fal":"y","constraints":[]}]}"#;
        assert!(Compression::parse(duplicate, 32).is_none());
        let stored = r#"{"messageId":32,"summary":"old","summ\u0061ry":"new","goals":[]}"#;
        assert!(Compression::restore(stored).is_none());
    }

    #[test]
    fn positional_model_notes_and_named_storage_remain_distinct() {
        let notes = Compression::parse(r#"["s",[["x",[]]]]"#, 32).unwrap();
        assert_eq!(notes.notes.goals[0].goal, "x");
        assert!(Compression::restore(r#"[32,1,"s",[]]"#).is_none());
        let stored = r#"{"messageId":32,"summary":"s","goals":[]}"#;
        let legacy = Compression::restore(stored).unwrap();
        assert_eq!(legacy.version, policy::legacy_version());
        assert_eq!(legacy.through, 32);
        for v in ["null", "-1", "1.5", "256"] {
            let text = stored.replace("{", &format!(r#"{{"version":{v},"#));
            assert!(Compression::restore(&text).is_none());
        }
    }
}
