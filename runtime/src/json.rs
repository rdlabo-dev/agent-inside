//! Conversions for internal records after parsing. Keep the raw token checks
//! for external inputs in model_json, before duplicate keys can be lost.
use crate::types::{FromValue, JsonText, ToValue};
use serde_json::{Map, Value};
use std::num::NonZeroU64;

impl JsonText for Value {
    fn encoded(&self) -> String {
        serde_json::to_string(self).unwrap()
    }
}

// Older records may use a positional array. Even optional fields occupy a slot.
pub(super) fn fields(mut value: Value, len: usize) -> Option<Value> {
    match &mut value {
        Value::Object(_) => (),
        // Read in declaration order with pop(), without allocating a map or keys.
        Value::Array(items) if items.len() == len => items.reverse(),
        _ => return None,
    }
    Some(value)
}

pub(super) fn field(fields: &mut Value, name: &str) -> Option<Value> {
    match fields {
        Value::Object(fields) => fields.remove(name),
        Value::Array(items) => items.pop(),
        _ => None,
    }
}

pub(super) fn tagged(mut value: Value, key: &str) -> Option<(String, Value)> {
    let tag = match &mut value {
        Value::Object(fields) => fields.remove(key)?,
        Value::Array(items) if !items.is_empty() => items.remove(0),
        _ => return None,
    };
    Some((String::from_value(Some(tag))?, value))
}

impl FromValue for Value {
    fn from_value(value: Option<Value>) -> Option<Self> {
        value
    }
}

impl FromValue for String {
    fn from_value(value: Option<Value>) -> Option<Self> {
        let Value::String(s) = value? else {
            return None;
        };
        Some(s)
    }
}

impl FromValue for Map<String, Value> {
    fn from_value(value: Option<Value>) -> Option<Self> {
        let Value::Object(fields) = value? else {
            return None;
        };
        Some(fields)
    }
}

impl FromValue for u8 {
    fn from_value(value: Option<Value>) -> Option<Self> {
        u8::try_from(value?.as_u64()?).ok()
    }
}

impl FromValue for u64 {
    fn from_value(value: Option<Value>) -> Option<Self> {
        value?.as_u64()
    }
}

impl FromValue for NonZeroU64 {
    fn from_value(value: Option<Value>) -> Option<Self> {
        NonZeroU64::new(value?.as_u64()?)
    }
}

impl FromValue for bool {
    fn from_value(value: Option<Value>) -> Option<Self> {
        value?.as_bool()
    }
}

// The original internally tagged action decoder accepts a unit variant
// as its name or a single key with a null or empty object payload.
pub(super) fn unit(value: Value) -> Option<String> {
    match value {
        Value::String(s) => Some(s),
        Value::Object(fields) if fields.len() == 1 => {
            let (key, value) = fields.into_iter().next()?;
            (value.is_null() || value.as_object().is_some_and(Map::is_empty)).then_some(key)
        }
        _ => None,
    }
}

impl<T: FromValue> FromValue for Option<T> {
    fn from_value(value: Option<Value>) -> Option<Self> {
        match value {
            None | Some(Value::Null) => Some(None),
            some => Some(Some(T::from_value(some)?)),
        }
    }
}

impl<T: FromValue> FromValue for Vec<T> {
    fn from_value(value: Option<Value>) -> Option<Self> {
        let Value::Array(items) = value? else {
            return None;
        };
        items
            .into_iter()
            .map(|item| T::from_value(Some(item)))
            .collect()
    }
}

macro_rules! scalar {
    ($($ty:ty),+) => {$(
        impl ToValue for $ty {
            fn to_value(&self) -> Value { self.clone().into() }
        }
    )+};
}
scalar!(String, Map<String, Value>, u64, f64, bool);

impl ToValue for Value {
    fn to_value(&self) -> Value {
        self.clone()
    }
}

impl ToValue for NonZeroU64 {
    fn to_value(&self) -> Value {
        self.get().into()
    }
}

impl<T: ToValue> ToValue for Option<T> {
    fn to_value(&self) -> Value {
        self.as_ref().map(ToValue::to_value).unwrap_or_default()
    }
}

impl<T: ToValue> ToValue for Vec<T> {
    fn to_value(&self) -> Value {
        Value::Array(self.iter().map(ToValue::to_value).collect())
    }
}

// Derived records and hand-written commands share the same key conversion
// and insertion code.
pub(super) fn insert(fields: &mut Map<String, Value>, name: &str, value: Value) {
    fields.insert(name.into(), value);
}

macro_rules! object {
    ({ $($key:literal : $value:expr),+ $(,)? }) => {{
        let mut fields = serde_json::Map::new();
        $(crate::json::insert(&mut fields, $key, ($value).into());)+
        serde_json::Value::Object(fields)
    }};
}
pub(super) use object;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::{Action, Guidance, Row, Terms};
    use serde_json::json;

    #[test]
    fn optional_fields_distinguish_absence_from_invalid_values() {
        let terms = json!({"revision":"r", "summary":"Book", "changes":{"total":220}});
        for warnings in [Value::Null, json!(["price changed"])] {
            let mut fields = terms.clone();
            fields["warnings"] = warnings;
            fields["extra"] = true.into();
            let decoded = Terms::from_value(Some(fields.clone())).unwrap().to_value();
            assert_eq!(decoded["warnings"], fields["warnings"]);
            assert!(decoded.get("extra").is_none());
        }
        let mut invalid = terms.clone();
        invalid["warnings"] = json!([true]);
        assert!(Terms::from_value(Some(invalid)).is_none());
        assert_eq!(
            Terms::from_value(Some(terms.clone())).unwrap().to_value(),
            terms
        );
    }

    #[test]
    fn positional_records_keep_exact_arity_and_unit_tags() {
        let receipt = json!(["receipt","a",{"completed":null},"Booked"]);
        assert_eq!(
            Action::from_value(Some(receipt)).unwrap().to_value(),
            json!({"state":"receipt","id":"a","status":"completed","text":"Booked"})
        );
        for bad in [
            json!(["receipt", "a", "completed"]),
            json!(["receipt","a",{"completed":false},null]),
            json!(["receipt","a",{"completed":null,"declined":null},null]),
        ] {
            assert!(Action::from_value(Some(bad)).is_none());
        }
    }

    #[test]
    fn positional_slots_keep_their_order_and_do_not_default_missing_values() {
        let fields = json!(["abc", ["book"], null, 3, true]);
        assert_eq!(
            Row::from_value(Some(fields)).unwrap().to_value(),
            json!({"id":"abc", "tools":["book"], "last":3, "structured":true})
        );
        for invalid in [
            json!(["abc", ["book"], null, 3]),
            json!(["abc", ["book"], null, 3, false, null]),
        ] {
            assert!(Row::from_value(Some(invalid)).is_none());
        }
    }

    #[test]
    fn saved_defaults_and_host_only_fields_stay_private() {
        let saved = json!({"id":"abc", "tools":["book"], "last":2});
        assert_eq!(
            Row::from_value(Some(saved.clone())).unwrap().to_value(),
            saved
        );
        let mut fields = saved;
        fields["structured"] = Value::Null;
        assert!(Row::from_value(Some(fields)).is_none());
        let clock = json!({"zone":"UTC", "local":"noon", "weekday":"Mon"});
        let context = json!(["private", clock, null]);
        let guidance = Guidance::from_value(Some(context)).unwrap();
        assert_eq!(
            serde_json::to_value(guidance).unwrap(),
            json!({"clock":clock})
        );
        assert!(Guidance::from_value(Some(json!({"unknown":true}))).is_none());
    }
}
