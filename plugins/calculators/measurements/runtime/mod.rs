//! Select one public measurement for a conversion or a single-bound comparison.
mod comparison;
mod conversion;

use crate::types::Measurement;
use alloc::{string::String, vec::Vec};

pub(crate) fn applicable(question: &str) -> bool {
    conversion::applicable(question) || comparison::applicable(question)
}

pub(crate) fn matches_field(question: &str, field: &str, description: &str) -> bool {
    comparison::matches_field(question, field, description)
        || conversion::matches_field(question, field, description)
}

pub(crate) fn calculate(input: &Measurement<'_>) -> Option<Vec<String>> {
    comparison::calculate(input).or_else(|| conversion::calculate(input))
}
