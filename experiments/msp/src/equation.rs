// Convert a single written length. No operator, field, product, permission
// or business outcome is inferred from a number in a question.
use super::{exponent, shift};

pub fn equation(text: &str, unit: &str) -> Option<String> {
    if text.len() + unit.len() >= crate::LIMIT || text.contains('\0') {
        return None;
    }
    let target = crate::field::length_unit(unit)?;
    let mut result = None;
    let mut rest = text;
    while let Some(start) = rest.find(|c: char| c.is_ascii_digit()) {
        let number = &rest[start..];
        let end = number
            .find(|c: char| !(c.is_ascii_digit() || c == '.'))
            .unwrap_or(number.len());
        let prefix = &text[..text.len() - number.len()];
        rest = &number[end..];
        let tail = rest.trim_start_matches([' ', '\t']);
        let Some(symbol) = ["mm", "cm", "km", "m"]
            .into_iter()
            .find(|s| tail.starts_with(s))
        else {
            continue;
        };
        // Spaces can separate a number into groups or hide an operator.
        // Check both ends of the expression, including across whitespace.
        let suffix = &tail[symbol.len()..];
        let left = prefix.trim_end().chars().next_back();
        let right = suffix.trim_start();
        if result.is_some()
            || prefix.ends_with(|c: char| c.is_ascii_alphabetic() || ".,:#_".contains(c))
            || left.is_some_and(|c| c.is_numeric() || "+-−/×–〜~".contains(c))
            || suffix.starts_with(|c: char| c.is_ascii_alphabetic() || c.is_numeric())
            || right.starts_with(['/', '^', '<', '_', '×', '−', '–', '〜', '~'])
            || right.starts_with("per ")
            || end > 32
        {
            return None;
        }
        let amount = &number[..end];
        let converted = shift(amount, exponent(symbol)? - exponent(target)?)?;
        result = Some((amount, symbol, converted));
    }
    let (amount, symbol, converted) = result?;
    (symbol != target).then(|| format!("{amount}{symbol}={converted}{target}"))
}
