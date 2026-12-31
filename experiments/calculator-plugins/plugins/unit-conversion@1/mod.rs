use crate::types::{Measurement, Number, Unit};
use crate::unit;

/// Bind the requested measurement to one public read before doing arithmetic.
pub(crate) fn calculate(input: &Measurement<'_>) -> Option<Vec<String>> {
    let [value] = input.values else { return None };
    let definition = unit::normalize(input.description);
    let (label, from) = unit::definition(&definition)?;
    let to = requested(&unit::normalize(input.question), label)?;
    if from == to {
        return None;
    }
    let n = from.convert(Number::parse(value)?, to)?;
    Some(vec![format!("{}{}", n.decimal(), to.symbol)])
}

// The complete request must ask for the disclosed quantity itself.
// A bound, rate or action would leave words outside this expression.
fn requested(text: &str, label: &str) -> Option<Unit> {
    let text = text.trim().trim_end_matches(['?', '。', '!', '.']).trim();
    let lower = text.to_ascii_lowercase();
    let (before, after) = lower.split_once(&label.to_ascii_lowercase())?;
    // Allow sentence case on an ordinary word, never on a code like abc-17.
    let matched = &text[before.len()..before.len() + label.len()];
    if matched != label {
        let first = label.split_whitespace().next()?.as_bytes();
        if first.len() < 2
            || !first[1..].iter().all(u8::is_ascii_lowercase)
            || matched.as_bytes()[1..] != label.as_bytes()[1..]
        {
            return None;
        }
    }
    let head = before.strip_suffix("the ").unwrap_or(before);
    if after.is_empty() {
        let what = "how many ";
        let unit = head.strip_prefix(what)?.strip_suffix(" is ")?;
        return unit::named(text.get(what.len()..what.len() + unit.len())?);
    }
    // The field cannot establish a past observation from a change of tense.
    let intent = head.strip_prefix("please ").unwrap_or(head);
    if !matches!(
        intent,
        "" | "what is "
            | "what's "
            | "what’s "
            | "show "
            | "show me "
            | "tell me "
            | "give me "
            | "convert "
    ) {
        return None;
    }

    // Keep the original SI symbol, including its case.
    let tail = &text[before.len() + label.len()..];
    if let Some(spec) = tail
        .strip_prefix(" in ")
        .or_else(|| tail.strip_prefix(" to "))
    {
        return unit::named(spec.strip_suffix(", please").unwrap_or(spec));
    }
    let tail = tail
        .strip_prefix(['は', 'が', 'を', '、'])
        .unwrap_or(tail)
        .trim();
    if let Some(spec) = tail.strip_prefix('何') {
        let (u, end) = unit::split(spec.trim_start())?;
        return matches!(end.trim(), "" | "ですか" | "ある" | "ありますか").then_some(u);
    }
    let (u, end) = unit::split(tail)?;
    let end = end.trim();
    let verb = end.strip_suffix("ください").unwrap_or(end);
    matches!(
        verb,
        "で" | "で教えて" | "で表示して" | "で知りたい" | "に換算して" | "に直して"
    )
    .then_some(u)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn note(question: &str, description: &str, value: &str) -> Option<String> {
        calculate(&Measurement {
            question,
            field: "value",
            description,
            values: &[value.to_owned()],
        })?
        .pop()
    }

    #[test]
    fn an_explicit_measure_and_unit_allow_an_exact_conversion() {
        for (q, description, x, expected) in [
            (
                "What is the mass in grams?",
                "Mass in kilograms.",
                "1.205",
                "1205g",
            ),
            (
                "走行距離を m で教えて",
                "走行距離（ｋｍ）",
                "0.0035",
                "3.5m",
            ),
            ("所要時間は何分ですか？", "所要時間 (s)", "45", "0.75min"),
            (
                "How many kilograms is the shipment mass?",
                "Shipment mass (g)",
                "1250",
                "1.25kg",
            ),
            (
                "Volume in millilitres?",
                "Volume in litres",
                "0.93",
                "930mL",
            ),
            (
                "Please give me the energy in kWh.",
                "Energy (Wh)",
                "15",
                "0.015kWh",
            ),
            (
                "長さをｃｍに換算してください",
                "長さ (mm)",
                "35.00001",
                "3.500001cm",
            ),
            (
                "Length in cm",
                "Length (m)",
                "1.234567890123456789",
                "123.4567890123456789cm",
            ),
        ] {
            assert_eq!(note(q, description, x).as_deref(), Some(expected), "{q}");
        }
    }

    #[test]
    fn a_mismatch_or_a_partial_expression_never_supplies_a_value() {
        for (q, description) in [
            ("Time in minutes", "Time (s)"),
            ("Weight in MG?", "Weight (g)"),
            ("ABC-17 in grams", "abc-17 (kg)"),
            ("Weight in grams", "Weight"),
            ("Weight in grams", "Weight in kg or g"),
            ("Weight in grams", "Weight (g) in kg"),
            ("Weight in grams", "Weight (kg/h)"),
            ("Weight in grams", "Weight (m)"),
            ("Is the mass under 1 kg per unit?", "Mass (g)"),
            ("運転時間は1時間半以上？", "運転時間（分）"),
            ("運転時間は15時 30分以下？", "運転時間（秒）"),
            ("所要時間は10分の1未満？", "所要時間（秒）"),
            ("全長をcmで", "有効長 (mm)"),
            ("Weight in kg?", "Weight (kg)"),
        ] {
            assert_eq!(note(q, description, "1"), None, "{q}: {description}");
        }
    }
}
