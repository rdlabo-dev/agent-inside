// The same wire snapshot is used by SQL, key/value and in-memory stores.
// Only IDs and execution state belong in state. Completed chat pairs have
// consecutive IDs within the pair, with gaps allowed between pairs.
use super::policy::COMPRESSION_FORMAT_VERSION;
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
        let mut state = input.remove("state")?;
        let pairs = state.as_object_mut()?.remove("pairs")?.as_u64()?;
        let mut row: Row = serde_json::from_value(state).ok()?;
        if row.last >= 1 << 53 {
            return None;
        }
        let Value::Array(messages) = input.remove("messages")? else {
            return None;
        };
        let mut messages = messages.into_iter();
        let mut previous = 0;
        for _ in 0..pairs {
            let reply = messages.as_slice().get(1)?["messageId"].as_u64()?;
            if reply <= previous + 1 || reply > row.last {
                return None;
            }
            row.history.push([
                read(&mut messages, reply - 1, "user")?,
                read(&mut messages, reply, "assistant")?,
            ]);
            row.replies.push(reply);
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
            .and_then(|notes| match notes {
                // Bindings isolate optional metadata inside nested JSON so malformed
                // extensions cannot invalidate the enclosing thread.
                Value::String(text) => serde_json::from_str(&text).ok(),
                value => Some(value),
            })
            .and_then(|notes| {
                let legacy = notes.get("version").is_none();
                serde_json::from_value::<Compression>(notes)
                    .ok()
                    .and_then(|mut c| match (legacy, c.version) {
                        // The initial unversioned notes have the same meaning as format v1.
                        (true, None) => {
                            c.version = Some(COMPRESSION_FORMAT_VERSION);
                            Some(c)
                        }
                        (false, Some(COMPRESSION_FORMAT_VERSION)) => Some(c),
                        _ => None,
                    })
            })
            .filter(|c| {
                c.through > 0
                    && row.replies.first().is_some_and(|id| c.through < id - 1)
                    && c.valid()
            });
        Some(row)
    }

    // Only new IDs can form the suffix. Trimming never discards a new message.
    pub(super) fn snapshot(&self, saved_through: u64) -> Value {
        let mut messages = Vec::new();
        // Review can still use the originals this turn. Only the uncovered suffix
        // goes into the next committed thread, in both SQL and key/value stores.
        let recent = self.recent();
        let ids = &self.replies[self.history.len() - recent.len()..];
        for (&reply, [user, assistant]) in ids.iter().zip(recent) {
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
        // The IDs already live on the messages. Keep the count to detect missing pairs.
        saved["state"]["pairs"] = json!(recent.len());
        if let Some(c) = &self.compression {
            saved["compression"] = json!(c);
        }
        saved
    }
}
