// Separate from prompt rewriting. Only evaluate one complete, explicit
// constraint for a field that the caller has already identified.
use crate::field::length_unit;

fn exponent(unit: &str) -> Option<isize> {
    match length_unit(unit)? {
        "mm" => Some(0),
        "cm" => Some(1),
        "m" => Some(3),
        "km" => Some(6),
        _ => None,
    }
}

fn condition(input: &str) -> Option<(&'static str, &str)> {
    let text = input.trim();
    for (marker, op) in [
        ("at least ", "ge"),
        ("at most ", "le"),
        ("over ", "gt"),
        ("under ", "lt"),
        (">=", "ge"),
        ("<=", "le"),
        ("≥", "ge"),
        ("≤", "le"),
        (">", "gt"),
        ("<", "lt"),
    ] {
        if let Some(rest) = text.strip_prefix(marker) {
            return Some((op, rest.trim_start()));
        }
    }
    for (marker, op) in [("以上", "ge"), ("以下", "le"), ("超", "gt"), ("未満", "lt")] {
        if let Some(rest) = text.strip_suffix(marker) {
            return Some((op, rest.trim_end()));
        }
    }
    None
}

// Convert powers of ten by moving the decimal point. Restrict this
// experiment to nonnegative decimal literals. No binary rounding or epsilon.
fn shift(raw: &str, power: isize) -> Option<String> {
    let (whole, fraction) = raw.split_once('.').unwrap_or((raw, ""));
    if whole.is_empty()
        || raw.ends_with('.')
        || (whole.len() > 1 && whole.starts_with('0'))
        || !whole
            .bytes()
            .chain(fraction.bytes())
            .all(|b| b.is_ascii_digit())
    {
        return None;
    }
    let mut digits = String::from(whole);
    digits.push_str(fraction);
    let split = whole.len() as isize + power;
    if split <= 0 {
        digits = format!("0.{}{}", "0".repeat((-split) as usize), digits);
    } else if split as usize >= digits.len() {
        digits.extend(std::iter::repeat_n('0', split as usize - digits.len()));
    } else {
        digits.insert(split as usize, '.');
    }
    let (left, right) = digits.split_once('.').unwrap_or((&digits, ""));
    let left = left.trim_start_matches('0');
    let mut out = String::from(if left.is_empty() { "0" } else { left });
    let right = right.trim_end_matches('0');
    if !right.is_empty() {
        out.push('.');
        out.push_str(right);
    }
    Some(out)
}

pub fn compare(value: &str, unit: &str, rule: &str) -> Option<String> {
    if value.len() + unit.len() + rule.len() > crate::LIMIT - 2 {
        return None;
    }
    let (operator, rest) = condition(rule)?;
    let pos = rest.find(|c: char| !c.is_ascii_digit() && c != '.')?;
    let power = exponent(rest[pos..].trim_start())? - exponent(unit)?;
    let threshold = shift(&rest[..pos], power)?;
    let raw = shift(value, 0)?;
    // With canonical spelling, integer width and lexicographic order suffice.
    let rank = |s: &str| s.find('.').unwrap_or(s.len());
    let order = (rank(&raw), &raw).cmp(&(rank(&threshold), &threshold));
    let matches = match operator {
        "ge" => order.is_ge(),
        "le" => order.is_le(),
        "gt" => order.is_gt(),
        "lt" => order.is_lt(),
        _ => return None,
    };
    Some(format!(
        r#"{{"operator":"{operator}","threshold":"{threshold}","matches":{matches}}}"#
    ))
}

#[cfg(feature = "equation")]
#[path = "equation.rs"]
mod conversion;
#[cfg(feature = "equation")]
pub use conversion::equation;
