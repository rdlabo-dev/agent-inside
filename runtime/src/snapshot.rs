// The same wire snapshot is used by SQL, key/value and in-memory stores.
// Only IDs and execution state belong in state. Completed chat pairs have
// consecutive IDs within the pair, with gaps allowed between pairs.
use super::types::{Action, Compression, Row};
use serde_json::{Value, json};

fn read(messages: &mut impl Iterator<Item = Value>, id: u64, role: &str) -> Option<String> {
    let message = messages.next()?;
    if message["messageId"].as_u64()? != id || message["role"] != role {
        return None;
    }
    let text = message["content"].as_str()?;
    (!text.trim().is_empty() && text.len() <= super::LIMIT).then(|| text.to_owned())
}

impl Row {
    pub(super) fn unpack(mut input: Value) -> Option<Self> {
        let input = input.as_object_mut()?;
        let mut row: Row = serde_json::from_value(input.remove("state")?).ok()?;
        if row.last >= 1 << 53 {
            return None;
        }
        let Value::Array(messages) = input.remove("messages")? else {
            return None;
        };
        let mut messages = messages.into_iter();
        let mut previous = 0;
        for &reply in &row.replies {
            if reply <= previous + 1 || reply > row.last {
                return None;
            }
            row.history.push([
                read(&mut messages, reply - 1, "user")?,
                read(&mut messages, reply, "assistant")?,
            ]);
            previous = reply;
        }
        match &mut row.action {
            Some(Action::Pending { question, .. } | Action::Claimed { question, .. })
                if row.last != 0 =>
            {
                if row.last <= previous || row.last == (1 << 53) - 1 {
                    return None;
                }
                *question = read(&mut messages, row.last, "user")?;
            }
            Some(Action::Receipt { text, .. }) if row.last == 0 => {
                if text.as_ref()?.trim().is_empty() {
                    return None;
                }
            }
            Some(Action::Receipt { text: Some(_), .. }) => return None,
            _ if previous != row.last => return None,
            _ => {}
        }
        if messages.next().is_some() {
            return None;
        }
        // Invalid notes must never prevent receipt recovery.
        row.compression = input
            .remove("compression")
            .and_then(|notes| serde_json::from_value::<Compression>(notes).ok())
            .filter(|c| {
                let id = c.through;
                id > 0
                    && id < previous
                    && (id < row.replies[0] - 1 || row.replies.contains(&id))
                    && c.valid()
            });
        Some(row)
    }

    // Only new IDs can form the suffix. Trimming never discards a new message.
    pub(super) fn snapshot(&self, saved_through: u64) -> Value {
        let mut messages = Vec::new();
        for (&reply, [user, assistant]) in self.replies.iter().zip(&self.history) {
            messages.push(json!({"messageId":reply-1,"role":"user","content":user}));
            messages.push(json!({"messageId":reply,"role":"assistant","content":assistant}));
        }
        if let Some(Action::Pending { question, .. } | Action::Claimed { question, .. }) =
            &self.action
            && !question.is_empty()
        {
            messages.push(json!({"messageId":self.last,"role":"user","content":question}));
        }
        let mut saved = json!({"state":self,"messages":messages,"added":self.last - saved_through});
        if let Some(c) = &self.compression {
            saved["compression"] = json!(c);
        }
        saved
    }
}
