use super::types::ChatFields;
use serde::de::{Deserializer, Error, MapAccess, Visitor};
use serde_json::{Map, Value};

impl<'de> Visitor<'de> for ChatFields {
    type Value = Map<String, Value>;

    fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("a chat request with unique fields")
    }

    fn visit_map<A: MapAccess<'de>>(self, mut fields: A) -> Result<Self::Value, A::Error> {
        let mut body = Map::new();
        while let Some((key, value)) = fields.next_entry()? {
            if body.insert(key, value).is_some() {
                return Err(A::Error::custom("duplicate chat field"));
            }
        }
        Ok(body)
    }
}

fn uuid(id: &str) -> bool {
    if matches!(
        id,
        "00000000-0000-0000-0000-000000000000" | "ffffffff-ffff-ffff-ffff-ffffffffffff"
    ) {
        return true;
    }
    id.len() == 36
        && id.bytes().enumerate().all(|(i, byte)| match i {
            8 | 13 | 18 | 23 => byte == b'-',
            14 => matches!(byte, b'1'..=b'8'),
            19 => matches!(byte.to_ascii_lowercase(), b'8' | b'9' | b'a' | b'b'),
            _ => byte.is_ascii_hexdigit(),
        })
}

// The prefix locates a row, never grants access. The locked transition
// compares the complete ID against the original offer or receipt.
pub(super) fn action_thread(id: &str) -> Option<&str> {
    let (thread, offer) = id.strip_prefix("v1.")?.split_once('.')?;
    (uuid(thread) && uuid(offer)).then_some(thread)
}

// Match Fetch decoding and ECMAScript trim.
pub(super) fn request(bytes: &[u8], model: bool, storage: bool, actions: bool) -> Option<String> {
    let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes);
    let mut json = serde_json::Deserializer::from_str(str::from_utf8(bytes).ok()?);
    let mut body = json.deserialize_map(ChatFields).ok()?;
    json.end().ok()?;
    if body.len() == 1 && (body.contains_key("approve") || body.contains_key("reject")) {
        let approved = body.contains_key("approve");
        let action = body.remove(if approved { "approve" } else { "reject" })?;
        body.insert(
            "threadId".into(),
            Value::from(action_thread(action.as_str()?)?),
        );
        body.insert("actionId".into(), action);
        body.insert("approved".into(), Value::Bool(approved));
    }
    let thread = match body.get("threadId") {
        Some(value) if !uuid(value.as_str()?) => return None,
        value => value.is_some(),
    };
    let fields = body.len();
    if let Some(value) = body.get_mut("question") {
        if fields != 1 + usize::from(thread) {
            return None;
        }
        let raw = value.as_str()?;
        let question =
            raw.trim_matches(|c: char| c == '\u{feff}' || (c != '\u{85}' && c.is_whitespace()));
        if question.is_empty() {
            return None;
        }
        if raw.len() != question.len() {
            *value = Value::String(question.to_owned());
        }
    } else {
        match fields {
            2 if thread && body.get("restore")?.as_bool()? => (),
            3 if thread && body.get("approved")?.is_boolean() => {
                let action = body.get("actionId")?.as_str()?;
                // The explicit thread form can also finish offers issued before v1.
                if !uuid(action) && action_thread(action)? != body.get("threadId")?.as_str()? {
                    return None;
                }
            }
            _ => return None,
        }
    }
    // Only valid requests can conflict. Malformed input stays a transport error.
    let supported = if body.contains_key("question") {
        model
    } else {
        actions
    };
    if !supported || (thread && !storage) {
        return Some(r#"{"finishReason":"thread_conflict","text":null}"#.into());
    }
    Some(Value::Object(body).to_string())
}

pub(super) fn status(reason: &str) -> u16 {
    match reason {
        "thread_conflict" => 409,
        "limit" => 429,
        _ => 200,
    }
}

pub(super) fn values(header: &str) -> impl Iterator<Item = &str> {
    let mut quoted = false;
    let mut escaped = false;
    header.split(move |c| {
        if escaped {
            escaped = false;
        } else if c == '\\' && quoted {
            escaped = true;
        } else if c == '"' {
            quoted = !quoted;
        }
        !quoted && c == ','
    })
}

// The chat endpoint offers JSON and SSE. A more specific range overrides
// a wildcard, even at zero weight. Keep explicit SSE opt-in on equal weights.
pub(super) fn stream(accept: &str) -> Option<bool> {
    let mut json = (0, 0);
    let mut events = (0, 0);
    'ranges: for range in values(accept) {
        let mut parts = range.trim().split(';');
        let media = parts.next()?.trim().to_ascii_lowercase();
        let mut weight = 1000;
        for param in parts {
            let Some((key, value)) = param.trim().split_once('=') else {
                continue;
            };
            // Both offered representations are unparameterized. A profile
            // applies only to that profile, even when its quoted value contains ";q=".
            if !key.trim().eq_ignore_ascii_case("q") {
                continue 'ranges;
            }
            weight = quality(value.trim()).unwrap_or(0);
        }
        for (target, kind, best) in [
            ("application/json", "application/*", &mut json),
            ("text/event-stream", "text/*", &mut events),
        ] {
            let specificity = if media == target {
                3
            } else if media == kind {
                2
            } else if media == "*/*" {
                1
            } else {
                continue;
            };
            *best = (*best).max((specificity, weight));
        }
    }
    (json.1 > 0 || events.1 > 0)
        .then_some(events.1 > json.1 || (events.1 == json.1 && events.0 == 3))
}

fn quality(raw: &str) -> Option<u16> {
    let (whole, fraction) = raw.split_once('.').unwrap_or((raw, ""));
    if fraction.len() > 3 || !fraction.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    match whole {
        "1" if fraction.bytes().all(|b| b == b'0') => Some(1000),
        "0" if fraction.is_empty() => Some(0),
        "0" => Some(fraction.parse::<u16>().ok()? * 10u16.pow(3 - fraction.len() as u32)),
        _ => None,
    }
}
