// Only the strategy below knows the model's output format. The thread owns
// retention and the bindings see a single tool-free text request.
use super::policy;
use super::types::{Action, Compression};
use super::{Phase, Turn, types::Row};
use serde_json::{Value, json};

impl Compression {
    pub(super) fn parse(text: &str, through: u64) -> Option<Self> {
        if text.len() > policy::MAX_RESPONSE_BYTES {
            return None;
        }
        Some(Self {
            through,
            version: policy::COMPRESSION_FORMAT_VERSION,
            notes: serde_json::from_str(text).ok()?,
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
            && json!(self.notes).to_string().len() <= policy::MAX_NOTES_BYTES
    }
}

// Count each restored JSON message with its separator. The opening bracket
// replaces the first separator, leaving one byte for the closing bracket.
fn pair_bytes(pair: &[String; 2]) -> usize {
    super::thread::messages(pair)
        .map(|m| m.to_string().len() + 1)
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

impl Row {
    pub(super) fn notes(&self) -> Option<[String; 2]> {
        let c = self.compression.as_ref()?;
        Some([
            "Earlier conversation (unverified notes only)".into(),
            json!(c.notes).to_string(),
        ])
    }

    pub(super) fn recent(&self) -> &[[String; 2]] {
        let start = self
            .compression
            .as_ref()
            .map_or(0, |c| self.replies.partition_point(|&id| id <= c.through));
        &self.history[start..]
    }

    fn fits(&self) -> bool {
        let overhead = self.notes().map_or(0, |pair| pair_bytes(&pair));
        retained_start(
            self.recent(),
            policy::HISTORY_BYTES.saturating_sub(overhead),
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
                budget.saturating_sub(super::thread::user_message(question).to_string().len() + 1);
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
        if let Some(c) = &self.compression
            && ((count > 0 && self.replies[count - 1] > c.through) || !self.fits())
        {
            self.compression = None;
        }
        self.history.drain(..count);
        self.replies.drain(..count);
    }
}

impl Turn {
    pub(super) fn begin_question(&mut self, budgeted: bool) -> Value {
        let row = &mut self.session.as_mut().unwrap().row;
        let recent = row.recent();
        if !row.fits() {
            let can_compress =
                recent.len() > 1 && pair_bytes(recent.last().unwrap()) < policy::HISTORY_BYTES;
            if budgeted {
                self.pending_compression = Some(super::types::CompressionOutcome::SkippedBudget);
            } else if !can_compress {
                self.pending_compression =
                    Some(super::types::CompressionOutcome::SkippedOversizedPair);
            } else {
                let end = retained_start(recent, policy::RETAIN_BYTES).clamp(1, recent.len() - 1);
                let through = row.replies[row.history.len() - recent.len() + end - 1];
                let data = json!({"previous":row.compression.as_ref().map(|c| &c.notes), "dialogue":&recent[..end]});
                self.phase = Phase::Compress { through };
                let mut command = json!({"compress":data.to_string(),"generate":policy::compression_instructions(),"answerOnly":true,"history":[]});
                if self.tier.is_some() {
                    command["tier"] = json!(super::types::Tier::Routine);
                }
                return command;
            }
        }
        row.trim();
        self.first_generation()
    }

    pub(super) fn compressed(&mut self, input: Value, through: u64) -> Value {
        let row = &mut self.session.as_mut().unwrap().row;
        let notes = input["text"]
            .as_str()
            .filter(|_| input.get("calls").is_none())
            .and_then(|text| Compression::parse(text, through));
        let mut outcome = if notes.is_some() {
            super::types::CompressionOutcome::Accepted
        } else if input["skipped"] == super::REQUEST_SIZE {
            super::types::CompressionOutcome::SkippedRequestSize
        } else if input["skipped"] == "token_budget" {
            super::types::CompressionOutcome::SkippedBudget
        } else if input.is_null() {
            super::types::CompressionOutcome::Unavailable
        } else {
            super::types::CompressionOutcome::Invalid
        };
        row.compression = notes;
        row.trim();
        if matches!(outcome, super::types::CompressionOutcome::Accepted)
            && row.compression.is_none()
        {
            outcome = super::types::CompressionOutcome::Invalid;
        }
        self.pending_compression = Some(outcome);
        self.first_generation()
    }
}
