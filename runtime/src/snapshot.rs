// The same wire snapshot is used by SQL, key/value and in-memory stores.
// Only IDs and execution state belong in state. Completed chat pairs have
// consecutive IDs within the pair, with gaps allowed between pairs.
use super::policy::COMPRESSION_FORMAT_VERSION;
use super::types::{Action, Compression, Row, Status};
use serde_json::{Value, json};

fn read(messages: &mut impl Iterator<Item = Value>, id: u64, role: &str) -> Option<String> {
    let message = messages.next()?;
    if message["messageId"].as_u64()? != id || message["role"] != role {
        return None;
    }
    let text = message["content"].as_str()?;
    // Older threads accepted questions under Rust's whitespace rules.
    let valid =
        !text.trim().is_empty() || (role == "user" && !super::http::trim_question(text).is_empty());
    (valid && text.len() <= super::LIMIT).then(|| text.to_owned())
}

impl Status {
    // The original internally tagged decoder accepted both null and an
    // empty object as the payload of a unit variant in a stored receipt.
    pub(super) fn from_receipt<'de, D: serde::Deserializer<'de>>(
        input: D,
    ) -> Result<Self, D::Error> {
        use serde::Deserialize;
        let mut value = Value::deserialize(input)?;
        if let Value::Object(fields) = &mut value
            && fields.len() == 1
            && let Some(payload) = fields.values_mut().next()
            && payload.as_object().is_some_and(serde_json::Map::is_empty)
        {
            *payload = Value::Null;
        }
        Self::deserialize(value).map_err(serde::de::Error::custom)
    }
}

impl Action {
    // Use the parsed JSON as the enum buffer. Keep both forms accepted by
    // the original decoder, with "state" in the object or the tag at index 0.
    fn unpack(mut value: Value) -> Option<Self> {
        use serde::Deserialize;
        use serde::de::value::{MapAccessDeserializer, MapDeserializer, SeqDeserializer};

        // A JSON object wrapper would reject positional fields. Give Serde
        // the sequence directly so the same variant definitions check both.
        if let Value::Array(items) = value {
            let mut items = items.into_iter();
            let tag = items.next()?;
            let fields = SeqDeserializer::<_, serde_json::Error>::new(items);
            let entry = MapDeserializer::new(std::iter::once((tag, fields)));
            return Self::deserialize(MapAccessDeserializer::new(entry)).ok();
        }
        let Value::String(tag) = value.as_object_mut()?.remove("state")? else {
            return None;
        };
        serde_json::from_value(Value::Object([(tag, value)].into_iter().collect())).ok()
    }

    fn snapshot(&self) -> Value {
        // A struct variant serializes as one entry keyed by its variant name.
        let Value::Object(entry) = json!(self) else {
            unreachable!()
        };
        let (tag, mut fields) = entry.into_iter().next().unwrap();
        fields["state"] = Value::String(tag);
        fields
    }
}

impl Row {
    pub(super) fn unpack(mut input: Value) -> Option<Self> {
        let input = input.as_object_mut()?;
        let mut state = input.remove("state")?;
        let fields = state.as_object_mut()?;
        let pairs = fields.remove("pairs")?.as_u64()?;
        // The action alone has the same nesting overhead as the original proposal or preview.
        let action = match (fields.remove("action"), input.get("actionJson")) {
            (Some(_), Some(_)) => return None,
            (None, Some(raw)) => serde_json::from_str(raw.as_str()?).ok()?,
            (inline, None) => inline.unwrap_or_default(),
        };
        let mut row: Row = serde_json::from_value(state).ok()?;
        if !action.is_null() {
            row.action = Some(Action::unpack(action)?);
        }
        if row.last >= 1 << 53 {
            return None;
        }
        let Value::Array(messages) = input.remove("messages")? else {
            return None;
        };
        // The oldest retained message can be an unanswered approval question.
        let first_uncovered = messages.first().and_then(|m| m["messageId"].as_u64());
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
        // Invalid or unsupported notes must never prevent receipt recovery.
        row.compression = input
            .get("compressionJson")
            .and_then(Value::as_str)
            // Serde also accepts positional arrays for structs. Snapshots require an object.
            .filter(|notes| notes.trim_start().starts_with('{'))
            .and_then(|notes| serde_json::from_str::<Compression>(notes).ok())
            .filter(|c| {
                c.version == COMPRESSION_FORMAT_VERSION
                    && c.through > 0
                    && first_uncovered.is_some_and(|id| c.through < id)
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
        if let Some(action) = &self.action {
            saved["state"]["action"] = action.snapshot();
        }
        // The IDs already live on the messages. Keep the count to detect missing pairs.
        saved["state"]["pairs"] = json!(self.history.len());
        if let Some(c) = &self.compression {
            saved["compressionJson"] = serde_json::to_string(c).unwrap().into();
        }
        saved
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saved_actions_keep_their_wire_shape_in_both_storage_formats() {
        for action in [
            json!({
                "state":"pending","id":"a","toolId":"booking.update",
                "call":{"name":"book","args":{"state":"AZ"}},
                "terms":{"revision":"r","summary":"Book","changes":{}},
                "approvalTimeoutMs":30,"expires":40
            }),
            json!({"state":"claimed","id":"a","toolId":"booking.update","name":"book"}),
            json!({"state":"receipt","id":"a","status":"completed","text":"Booked"}),
        ] {
            let saved = json!({
                "state":{"id":"i","tools":["book"],"last":0,"pairs":0},
                "messages":[],"actionJson":action.to_string()
            });
            let row = Row::unpack(saved).unwrap();
            let snapshot = row.snapshot(0);
            assert_eq!(snapshot["state"]["action"], action);
            assert_eq!(Row::unpack(snapshot.clone()).unwrap().snapshot(0), snapshot);
        }
    }

    #[test]
    fn positional_actions_restore_as_named_fields() {
        for fields in [
            json!(["pending","booking.update","a",{"name":"book","args":{}},
                {"revision":"r","summary":"Book","changes":{}},null,40]),
            json!(["claimed", "booking.update", "a", "book"]),
            json!(["receipt", "a", "completed", "Booked"]),
        ] {
            let named = Action::unpack(fields.clone()).unwrap().snapshot();
            assert_eq!(named["state"], fields[0]);
            assert_eq!(named["id"], "a");
            assert_eq!(Action::unpack(named.clone()).unwrap().snapshot(), named);
        }
        assert!(Action::unpack(json!(["receipt", "a", "completed", "Booked", 1])).is_none());
    }

    #[test]
    fn saved_actions_reject_external_tags_and_mixed_variants() {
        for action in [
            json!({"claimed":{"id":"a","toolId":"booking.update","name":"book"}}),
            json!({"state":"claimed","id":"a","toolId":"booking.update","name":"book","expires":1}),
            json!({"state":"unknown","id":"a","toolId":"booking.update","name":"book"}),
        ] {
            assert!(
                Row::unpack(json!({
                    "state":{"id":"i","tools":["book"],"last":0,"pairs":0,"action":action},
                    "messages":[]
                }))
                .is_none()
            );
        }
    }
}
