//! Canonicalize the visible JSON number, without first converting it to f64.
const MAX: &str = "9007199254740991";

fn digits(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit())
}

pub(crate) fn canonical(token: &str) -> Option<String> {
    let unsigned = token.strip_prefix('-').unwrap_or(token);
    let (mantissa, exponent) = unsigned.split_once(['e', 'E']).unwrap_or((unsigned, "0"));
    if !digits(exponent.strip_prefix(['+', '-']).unwrap_or(exponent)) {
        return None;
    }
    let (whole, fraction) = match mantissa.split_once('.') {
        Some((w, f)) if digits(f) => (w, f),
        Some(_) => return None,
        None => (mantissa, ""),
    };
    if !digits(whole) || whole.len() > 1 && whole.starts_with('0') {
        return None;
    }
    let raw = [whole, fraction].concat();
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
    let s = if point <= 0 {
        let zeros = (-point) as usize;
        if 2 + zeros + significant.len() > 38 {
            return None;
        }
        ["0.", &"0".repeat(zeros), significant].concat()
    } else {
        let point = point as usize;
        if point >= significant.len() {
            [significant, &"0".repeat(point - significant.len())].concat()
        } else {
            if significant.len() == 38 {
                return None;
            }
            [&significant[..point], ".", &significant[point..]].concat()
        }
    };
    if point == 16 && s.as_str() > MAX {
        return None;
    }
    Some(s)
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
