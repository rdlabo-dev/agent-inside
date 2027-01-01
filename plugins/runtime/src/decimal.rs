//! Canonicalize the visible JSON number, without first converting it to f64.
use crate::unit;
use alloc::string::String;

const MAX: &str = "9007199254740991";

fn digits(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit())
}

pub(crate) fn canonical(token: &str) -> Option<String> {
    let unsigned = token.strip_prefix('-').unwrap_or(token);
    let (mantissa, exponent) = unit::split_phrase(unsigned, "e").unwrap_or((unsigned, "0"));
    if !digits(
        exponent
            .strip_prefix(['+', '-'].as_slice())
            .unwrap_or(exponent),
    ) {
        return None;
    }
    let (whole, fraction) = match unit::split_first(mantissa, ".") {
        Some((w, f)) if digits(f) => (w, f),
        Some(_) => return None,
        None => (mantissa, ""),
    };
    if !digits(whole) || whole.len() > 1 && whole.starts_with('0') {
        return None;
    }
    let mut raw = String::with_capacity(whole.len() + fraction.len());
    raw.push_str(whole);
    raw.push_str(fraction);
    let significant = raw.trim_start_matches('0');
    if significant.is_empty() {
        return Some("0".into());
    }
    if token.starts_with('-') {
        return None;
    }
    let point = (whole.len() as i64)
        .checked_add(exponent.parse::<i64>().ok()?)?
        .checked_sub((raw.len() - significant.len()) as i64)?;
    let significant = significant.trim_end_matches('0');
    // At most 36 places after "0.", or an integer with at most 16 digits.
    if !(-35..=16).contains(&point) || significant.len() > 38 {
        return None;
    }
    let s = render(significant, point);
    if s.len() > 38 {
        return None;
    }
    if point == 16 && s.as_str() > MAX {
        return None;
    }
    Some(s)
}

// Both callers supply a bounded decimal point and ASCII digits with no
// trailing zeros. A unit conversion may shift beyond the input token limits.
pub(crate) fn render(digits: &str, point: i64) -> String {
    let mut text = String::with_capacity(38);
    if point <= 0 {
        text.push_str("0.");
        text.extend(core::iter::repeat_n('0', (-point) as usize));
        text.push_str(digits);
    } else {
        let point = point as usize;
        text.push_str(digits);
        if point < digits.len() {
            text.insert(point, '.');
        } else {
            text.extend(core::iter::repeat_n('0', point - digits.len()));
        }
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn equivalent_public_numbers() {
        for (t, expected) in [
            ("0.00001", "0.00001"),
            ("1e-05", "0.00001"),
            ("-0.0", "0"),
            ("1.2300e+3", "1230"),
            ("12.300", "12.3"),
            ("0.42e2", "42"),
            ("9007199254740991.000", MAX),
            ("9.007199254740991e15", MAX),
        ] {
            assert_eq!(canonical(t).as_deref(), Some(expected), "{t}");
        }
        assert_eq!(canonical("1e-36").unwrap().len(), 38);
    }

    #[test]
    fn decline_before_expanding_unbounded_exponents() {
        for t in [
            "",
            "+1",
            "-1",
            "1e9999999999",
            "1e-37",
            "1e-9223372036854775808",
            "true",
            "1e",
            "1++",
            ".2",
            "1.",
            "01",
            "null",
            "9007199254740991.01",
            "9007199254740992",
        ] {
            assert!(canonical(t).is_none(), "{t}");
        }
    }
}
