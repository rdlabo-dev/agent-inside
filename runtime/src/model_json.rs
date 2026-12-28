// Native decoders can discard earlier fields or round a decimal before
// validation. Inspect the original tokens while they are still available.
use serde_json::{Deserializer, Map, Number, Value};
use std::collections::BTreeSet;

pub(super) fn same_object(a: &Map<String, Value>, b: &Map<String, Value>) -> bool {
    a.len() == b.len()
        && a.iter()
            .all(|(key, value)| b.get(key).is_some_and(|other| same_value(value, other)))
}

pub(super) fn same_value(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(a), Value::Number(b)) => same_number(a, b),
        (Value::Object(a), Value::Object(b)) => same_object(a, b),
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same_value(a, b))
        }
        _ => a == b,
    }
}

fn same_number(a: &Number, b: &Number) -> bool {
    let (integer, float) = match (a.is_f64(), b.is_f64()) {
        (true, false) => (b, a.as_f64().unwrap()),
        (false, true) => (a, b.as_f64().unwrap()),
        _ => return a == b,
    };
    // Convert toward integers so rounding cannot erase a difference above 2^53.
    // The wider type also keeps a saturated conversion outside the JSON integer range.
    float.fract() == 0.0
        && integer
            .as_i64()
            .map(i128::from)
            .or_else(|| integer.as_u64().map(i128::from))
            == Some(float as i128)
}

pub(super) fn valid(text: &str, model_input: bool) -> bool {
    if serde_json::from_str::<serde::de::IgnoredAny>(text).is_err() {
        return false;
    }
    let mut objects: Vec<BTreeSet<String>> = Vec::new();
    let mut rest = text;
    while let Some(&byte) = rest.as_bytes().first() {
        match byte {
            b'"' => {
                let mut strings = Deserializer::from_str(rest).into_iter::<String>();
                let Some(Ok(field)) = strings.next() else {
                    return false;
                };
                rest = rest[strings.byte_offset()..].trim_start();
                if rest.starts_with(':')
                    && !objects.last_mut().is_some_and(|keys| keys.insert(field))
                {
                    return false;
                }
                continue;
            }
            b'-' | b'0'..=b'9' => {
                let mut numbers = Deserializer::from_str(rest).into_iter::<f64>();
                let Some(Ok(number)) = numbers.next() else {
                    return false;
                };
                let (token, tail) = rest.split_at(numbers.byte_offset());
                if token.contains(['.', 'e', 'E']) && !round_trips(token, number, model_input) {
                    return false;
                }
                rest = tail;
                continue;
            }
            b'{' => objects.push(BTreeSet::new()),
            b'}' => {
                objects.pop();
            }
            _ => {}
        }
        rest = &rest[1..];
    }
    true
}

// Compare decimal values, allowing spelling differences such as 1.990e1
// and 19.9. Plain integer tokens keep the binding's own integer checks.
fn round_trips(token: &str, number: f64, model_input: bool) -> bool {
    fn same(token: &str, rendered: &str) -> bool {
        token == rendered || decimal(token) == decimal(rendered)
    }
    // A midpoint such as 70368744177664.125 prints with .12 in JSON
    // but .13 in Rust Display, used by Pydantic for Decimal fields.
    // App results and saved replies only need to survive JSON itself.
    same(token, &serde_json::to_string(&number).unwrap())
        && (!model_input || same(token, &number.to_string()))
}

fn decimal(token: &str) -> Option<(String, i64)> {
    let unsigned = token.trim_start_matches('-');
    let (mantissa, exponent) = unsigned.split_once(['e', 'E']).unwrap_or((unsigned, "0"));
    let digits = mantissa.replace('.', "");
    let significant = digits.trim_matches('0');
    if significant.is_empty() {
        return Some((String::new(), 0));
    }
    let places = mantissa.split_once('.').map_or(0, |(_, tail)| tail.len());
    let zeros = digits.len() - digits.trim_end_matches('0').len();
    let power = exponent
        .parse::<i64>()
        .ok()?
        .checked_add(zeros as i64 - places as i64)?;
    Some((significant.to_owned(), power))
}

#[cfg(test)]
mod tests {
    use crate::Turn;

    fn valid(text: &str) -> bool {
        Turn::valid_model_json(text)
    }

    #[test]
    fn app_output_keeps_json_checks_without_reinterpreting_floats_as_decimals() {
        assert!(Turn::valid_app_json("1.0000076293945312"));
        assert!(!Turn::valid_app_json("70368744177664.01"));
        assert!(!Turn::valid_app_json(r#"{"id":1,"id":2}"#));
    }

    #[test]
    fn reject_ambiguity_only_within_one_object() {
        assert!(valid(r#"[{"id":1,"info":{"id":2}},{"id":"\"id\":0"}]"#));
        assert!(!valid(r#"{"list":[{"id":1, "i\u0064" :2}]}"#));
        assert!(!valid(r#"{"id":NaN,"id":4}"#));
    }

    #[test]
    fn preserve_decimal_values_across_json_decoders() {
        assert!(valid(
            "[0e-999, -0.0, 10e-1, 1.2500e2, 1.25, 1e-20, 1e20, -1.990e1, 19.9900, 5e-324]"
        ));
        for n in [
            "-1e-999",
            "1e-99999999999999999999",
            "100.000000000000001",
            "3.9999999999999999",
            "1e999",
            "70368744177664.01",
            "70368744177664.12",
            "-70368744177664.62",
            "-9.007199254740991e13",
            "1.234567890123456789",
        ] {
            assert!(!valid(n), "{n}");
        }
    }
}
