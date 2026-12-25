// The same wire snapshot is used by SQL, key/value and in-memory stores.
// Only IDs and execution state belong in state. Completed chat pairs have
// consecutive IDs within the pair, with gaps allowed between pairs.
use super::policy::COMPRESSION_FORMAT_VERSION;
use super::types::{Action, Compression, NotesVersion, Row, Versioned, VersionedVisitor};
use serde::de::{IgnoredAny, MapAccess, Visitor};
use serde_json::value::RawValue;
use serde_json::{Value, json};

impl<'de> Visitor<'de> for VersionedVisitor {
    type Value = Versioned;

    fn expecting(&self, formatter: &mut std::fmt::Formatter) -> std::fmt::Result {
        formatter.write_str("compression notes")
    }

    fn visit_map<A>(self, mut map: A) -> Result<Self::Value, A::Error>
    where
        A: MapAccess<'de>,
    {
        let mut version = None;
        while let Some(key) = map.next_key::<String>()? {
            if key == "version" {
                if version.is_some() {
                    return Err(serde::de::Error::duplicate_field("version"));
                }
                version = Some(map.next_value::<Box<RawValue>>()?);
            } else {
                map.next_value::<IgnoredAny>()?;
            }
        }
        Ok(Versioned { version })
    }
}

impl<'de> serde::Deserialize<'de> for Versioned {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        deserializer.deserialize_map(VersionedVisitor)
    }
}

fn notes_version(raw: &str) -> Option<NotesVersion> {
    let versioned: Versioned = serde_json::from_str(raw).ok()?;
    let Some(version) = versioned.version.as_deref().map(RawValue::get) else {
        return Some(NotesVersion::Legacy);
    };
    if !version.bytes().all(|byte| byte.is_ascii_digit()) {
        return Some(NotesVersion::Invalid);
    }
    let supported = match version.parse::<u64>() {
        Ok(version) => version,
        Err(_) => return Some(NotesVersion::Future),
    };
    Some(match supported {
        version if version > u64::from(COMPRESSION_FORMAT_VERSION) => NotesVersion::Future,
        version if version == u64::from(COMPRESSION_FORMAT_VERSION) => NotesVersion::Current,
        _ => NotesVersion::Invalid,
    })
}

fn portable_integers(raw: &str) -> bool {
    const MAX_SAFE: &str = "9007199254740991";
    let bytes = raw.as_bytes();
    let mut index = 0;
    let mut string = false;
    let mut escaped = false;
    while index < bytes.len() {
        let byte = bytes[index];
        if string {
            if escaped {
                escaped = false;
            } else if byte == b'\\' {
                escaped = true;
            } else if byte == b'"' {
                string = false;
            }
            index += 1;
            continue;
        }
        if byte == b'"' {
            string = true;
            index += 1;
            continue;
        }
        if byte != b'-' && !byte.is_ascii_digit() {
            index += 1;
            continue;
        }
        if byte == b'-' {
            index += 1;
        }
        let digits_start = index;
        while index < bytes.len() && bytes[index].is_ascii_digit() {
            index += 1;
        }
        let digits_end = index;
        let mut integer = digits_end > digits_start;
        if index < bytes.len() && bytes[index] == b'.' {
            integer = false;
            index += 1;
            while index < bytes.len() && bytes[index].is_ascii_digit() {
                index += 1;
            }
        }
        if index < bytes.len() && matches!(bytes[index], b'e' | b'E') {
            integer = false;
            index += 1;
            if index < bytes.len() && matches!(bytes[index], b'+' | b'-') {
                index += 1;
            }
            while index < bytes.len() && bytes[index].is_ascii_digit() {
                index += 1;
            }
        }
        if integer {
            let digits = raw[digits_start..digits_end].trim_start_matches('0');
            if digits.len() > MAX_SAFE.len()
                || (digits.len() == MAX_SAFE.len() && digits > MAX_SAFE)
            {
                return false;
            }
        }
    }
    true
}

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
        if let Some(raw) = input.remove("compression").map(|notes| match notes {
            // Bindings isolate optional metadata inside nested JSON so malformed
            // extensions cannot invalidate the enclosing thread.
            Value::String(text) => text,
            value => value.to_string(),
        }) && let Some(version) = notes_version(&raw)
        {
            match version {
                NotesVersion::Future => row.unsupported_compression = Some(raw),
                NotesVersion::Invalid => {}
                version => {
                    if !portable_integers(&raw) {
                        row.unsupported_compression = Some(raw);
                    } else if let Ok(notes) = serde_json::from_str::<Value>(&raw) {
                        let legacy = matches!(version, NotesVersion::Legacy);
                        row.compression = serde_json::from_value::<Compression>(notes)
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
                            .filter(|c| {
                                c.through > 0
                                    && row.replies.first().is_some_and(|id| c.through < id - 1)
                                    && c.valid()
                            });
                    } else {
                        // Valid JSON numbers can exceed the runtime's value representation.
                        // Keep even a current-version artifact opaque rather than rewriting it.
                        row.unsupported_compression = Some(raw);
                    }
                }
            }
        }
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
        } else if let Some(notes) = &self.unsupported_compression {
            saved["compression"] = Value::String(notes.clone());
        }
        saved
    }
}
