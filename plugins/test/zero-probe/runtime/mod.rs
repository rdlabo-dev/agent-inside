// Only copied into a temporary build. Never available to the normal package.
use crate::types::Measurement;
use alloc::{
    format,
    string::{String, ToString},
    vec::Vec,
};

const PAIRS: &str = "Can I pair up all the items in each box?";

pub(crate) fn applicable(question: &str) -> bool {
    question == PAIRS || question.ends_with(" zero?") || question.starts_with("Show decimals for ")
}

pub(crate) fn matches_field(question: &str, field: &str, description: &str) -> bool {
    (question == PAIRS && field == "count" && description == "Item count")
        || question == format!("Is {description} zero?")
        || question == format!("Show decimals for {description}")
}

pub(crate) fn calculate(input: &Measurement<'_>) -> Option<Vec<String>> {
    if !matches_field(input.question, input.field, input.description) {
        return None;
    }
    if input.question.starts_with("Show decimals for ") {
        return Some(input.values.to_vec());
    }
    input
        .values
        .iter()
        .map(|value| {
            if input.question == PAIRS {
                Some(value.parse::<u64>().ok()?.is_multiple_of(2).to_string())
            } else {
                Some(format!("{}=0: {}", input.field, value == "0"))
            }
        })
        .collect()
}
