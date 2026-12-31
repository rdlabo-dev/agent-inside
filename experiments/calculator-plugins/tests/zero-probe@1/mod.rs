// Only copied into a temporary build. Never available to the normal package.
use crate::types::Measurement;

pub(crate) fn calculate(input: &Measurement<'_>) -> Option<Vec<String>> {
    if input.question != format!("Is {} zero?", input.description) {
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
