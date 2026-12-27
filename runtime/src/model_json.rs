// Native JSON decoders discard earlier fields and can turn a fraction into an
// integer before a schema sees it. Inspect the original tokens, not a re-encoding.
use serde_json::Deserializer;
use std::collections::BTreeSet;

pub(super) fn valid(text: &str) -> bool {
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
                if number.fract() == 0.0 && fractional(token) {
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

// Count trailing decimal zeroes before applying the exponent. For example,
// 10e-1 is an integer, but 1e-999 is not even when it decodes as zero.
fn fractional(token: &str) -> bool {
    let unsigned = token.trim_start_matches('-');
    let (digits, exponent) = unsigned.split_once(['e', 'E']).unwrap_or((unsigned, "0"));
    let scale = digits.split_once('.').map_or(0, |(_, tail)| tail.len());
    let mut zeros = 0;
    for byte in digits.bytes().rev() {
        match byte {
            b'.' => continue,
            b'0' => zeros += 1,
            _ => {
                return exponent
                    .parse::<i64>()
                    .ok()
                    .is_none_or(|exp| exp < scale as i64 - zeros);
            }
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::valid;

    #[test]
    fn reject_ambiguity_only_within_one_object() {
        assert!(valid(r#"[{"id":1,"info":{"id":2}},{"id":"\"id\":0"}]"#));
        assert!(!valid(r#"{"list":[{"id":1, "i\u0064" :2}]}"#));
        assert!(!valid(r#"{"id":NaN,"id":4}"#));
    }

    #[test]
    fn retain_integers_and_fractions_but_not_fractions_rounded_to_integers() {
        assert!(valid("[0e-999, -0.0, 10e-1, 1.2500e2, 1.25, 1e-20, 1e20]"));
        for n in [
            "-1e-999",
            "1e-99999999999999999999",
            "100.000000000000001",
            "3.9999999999999999",
            "1e999",
        ] {
            assert!(!valid(n), "{n}");
        }
    }
}
