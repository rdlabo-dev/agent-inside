// Only copied into a temporary build. Never available to the normal package.
use crate::types::Measurement;
use alloc::{format, string::String, vec::Vec};

pub(crate) fn matches_field(question: &str, _field: &str, description: &str) -> bool {
    question == format!("Is {description} zero?")
}

pub(crate) fn calculate(input: &Measurement<'_>) -> Option<Vec<String>> {
    if !matches_field(input.question, input.field, input.description) {
        return None;
    }
    Some(
        input
            .values
            .iter()
            .map(|value| format!("{}=0: {}", input.field, value == "0"))
            .collect(),
    )
}
