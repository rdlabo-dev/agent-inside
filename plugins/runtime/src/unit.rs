use crate::types::{Dimension, Marker, Number, Prefix, Unit};
use Dimension::*;
use alloc::borrow::Cow;

// All markers are short fixed literals. Use one search for grammatical
// separators and exact tokens, checking UTF-8 boundaries at the split.
fn split_marker<'a>(text: &'a str, marker: &str, mode: Marker) -> Option<(&'a str, &'a str)> {
    let mut spans = text.as_bytes().windows(marker.len().max(1));
    let found = |part: &[u8]| match mode {
        Marker::LastIgnoringCase => part.eq_ignore_ascii_case(marker.as_bytes()),
        _ => part == marker.as_bytes(),
    };
    let i = match mode {
        Marker::First => spans.position(found),
        _ => spans.rposition(found),
    }?;
    Some((text.get(..i)?, text.get(i + marker.len()..)?))
}

pub(crate) fn split_first<'a>(text: &'a str, marker: &str) -> Option<(&'a str, &'a str)> {
    split_marker(text, marker, Marker::First)
}

pub(crate) fn split_last<'a>(text: &'a str, marker: &str) -> Option<(&'a str, &'a str)> {
    split_marker(text, marker, Marker::Last)
}

// Only fold full-width ASCII in the temporary view. Never rewrite the message.
pub fn normalize(s: &str) -> Cow<'_, str> {
    let wide = |c| ('！'..='～').contains(&c);
    if !s.contains(wide) {
        return Cow::Borrowed(s);
    }
    Cow::Owned(
        s.chars()
            .map(|c| {
                if wide(c) {
                    (c as u32 - 0xfee0) as u8 as char
                } else {
                    c
                }
            })
            .collect(),
    )
}

// Scale relative to the smallest unit of each dimension. Symbols are case sensitive.
#[rustfmt::skip]
const UNITS: &[(&str, Dimension, u32, &[&str])] = &[
    ("mm", Length, 1, &["millimeter","millimetre","ミリメートル"]),
    ("cm", Length, 10, &["centimeter","centimetre","センチメートル","センチ"]),
    ("km", Length, 1_000_000, &["kilometer","kilometre","キロメートル"]),
    ("m", Length, 1_000, &["meter","metre","メートル"]),
    ("mg", Mass, 1, &["milligram","ミリグラム"]),
    ("kg", Mass, 1_000_000, &["kilogram","キログラム"]),
    ("g", Mass, 1_000, &["gram","グラム"]),
    ("mL", Volume, 1, &["milliliter","millilitre","ミリリットル"]),
    ("L", Volume, 1_000, &["liter","litre","リットル"]),
    ("ms", Duration, 1, &["millisecond","ミリ秒"]),
    ("s", Duration, 1_000, &["second","秒"]),
    ("min", Duration, 60_000, &["minute","分"]),
    ("h", Duration, 3_600_000, &["hour","時間"]),
    ("Wh", Energy, 1, &["watt-hour","watt hour","ワット時"]),
    ("kWh", Energy, 1_000, &["kilowatt-hour","kilowatt hour","キロワット時"]),
];

pub fn split(s: &str) -> Option<(Unit, &str)> {
    let boundary = |tail: &str| !tail.as_bytes().first().is_some_and(u8::is_ascii_alphabetic);
    for &(symbol, dimension, scale, names) in UNITS {
        let u = Unit {
            symbol,
            dimension,
            scale,
        };
        let spelling = match symbol {
            "mL" if s.starts_with("ml") => "ml",
            "L" if s.starts_with('l') => "l",
            _ => symbol,
        };
        if let Some(tail) = s.strip_prefix(spelling).filter(|v| boundary(v)) {
            return Some((u, tail));
        }
        for name in names {
            if s.get(..name.len())
                .is_some_and(|p| p.eq_ignore_ascii_case(name))
            {
                let mut tail = s.get(name.len()..)?;
                if name.is_ascii() {
                    tail = tail
                        .strip_prefix('s')
                        .or_else(|| tail.strip_prefix('S'))
                        .unwrap_or(tail);
                    if !boundary(tail) {
                        continue;
                    }
                }
                return Some((u, tail));
            }
        }
    }
    None
}

// An initial 各 can belong to a name. If both the schema and the
// question contain it, require separate evidence of a plural request.
// A prefix on the schema alone can introduce ambiguity but cannot
// establish that the user requested this field.
pub fn subjects<'a, 'b>(text: &'a str, label: &'b str) -> (&'a str, &'b str, Prefix) {
    let explicit = text.strip_prefix("それぞれの");
    let text = explicit.unwrap_or(text);
    let label = label.strip_prefix("それぞれの").unwrap_or(label);
    match (text.strip_prefix('各'), label.strip_prefix('各')) {
        (Some(_), Some(_)) if explicit.is_none() => (text, label, Prefix::Shared),
        (Some(q), None) => (q, label, Prefix::Each),
        (None, Some(s)) => (text, s, Prefix::SourceOnly),
        _ if explicit.is_some() => (text, label, Prefix::Each),
        _ => (text, label, Prefix::Plain),
    }
}

pub fn named(word: &str) -> Option<Unit> {
    let (unit, rest) = split(word.trim())?;
    rest.is_empty().then_some(unit)
}

// Sentence case and title case vary by word. Keep codes (AX-17), initialisms
// and internal capitalization intact, including in a multi-word subject.
pub fn same_name(text: &str, label: &str) -> bool {
    if !text.eq_ignore_ascii_case(label) {
        return false;
    }
    let mut different_initial = false;
    let bytes = text.as_bytes();
    for (i, (&a, &b)) in bytes.iter().zip(label.as_bytes()).enumerate() {
        if i == 0 || bytes[i - 1] == b' ' {
            different_initial = a != b;
            if different_initial && !bytes.get(i + 1).is_some_and(u8::is_ascii_lowercase) {
                return false;
            }
        } else if a != b || (different_initial && a != b' ' && !a.is_ascii_lowercase()) {
            return false;
        }
    }
    true
}

// Only the grammatical separator is case insensitive. Preserve the
// original subject codes and unit symbols on either side.
pub fn split_phrase<'a>(text: &'a str, separator: &str) -> Option<(&'a str, &'a str)> {
    split_marker(text, separator, Marker::LastIgnoringCase)
}

// Read the stored unit only from the public field description.
pub fn definition(description: &str) -> Option<(&str, Unit)> {
    if description.chars().any(char::is_control) {
        return None;
    }
    let text = description.trim().trim_end_matches(['.', '。'].as_slice());
    let (label, word) = if let Some(pair) = [("(", ")"), ("[", "]")]
        .into_iter()
        .find_map(|(open, close)| split_last(text.strip_suffix(close)?, open))
    {
        pair
    } else if let Some(stem) = ["で表す", "で表します", "で表した値です", "で記録した値です"]
        .iter()
        .find_map(|s| text.strip_suffix(s))
    {
        split_last(stem, "を")?
    } else {
        split_phrase(text, " in ")?
    };
    let label = label.trim();
    if label.is_empty()
        || label.contains(['(', '[', '/', '。', ';'].as_slice())
        || label
            .split_whitespace()
            .any(|word| word.is_ascii() && named(word).is_some())
    {
        return None;
    }
    Some((label, named(word)?))
}

impl Unit {
    // Compare only the scale difference. Overflow abstains for the whole batch.
    pub fn satisfies(self, mut value: Number, op: &str, to: Unit, bound: Number) -> Option<bool> {
        // Compare both sides in the same scale without rounding a repeating
        // decimal such as 61 seconds expressed in minutes.
        let (factor, divisor) = self.scale_value(&mut value, to)?;
        let difference = bound.places - value.places;
        // The scale factor itself must fit in i128, even for zero.
        if difference.unsigned_abs() > 38 {
            return None;
        }
        fn scaled(raw: i128, factor: u32, places: i32) -> Option<i128> {
            let mut result = raw.checked_mul(i128::from(factor))?;
            for _ in 0..places {
                result = result.checked_mul(10)?;
            }
            Some(result)
        }
        let left = scaled(value.raw, factor, difference)?;
        let right = scaled(bound.raw, divisor, -difference)?;
        match op {
            ">=" => Some(left >= right),
            "<=" => Some(left <= right),
            ">" => Some(left > right),
            "<" => Some(left < right),
            _ => None,
        }
    }

    // Conversion for the roll-cutting request needs only decimal shifts.
    // Reject any residual ratio instead of rounding it.
    pub fn convert_decimal(self, mut value: Number, to: Unit) -> Option<Number> {
        let (factor, divisor) = self.scale_value(&mut value, to)?;
        (factor == divisor).then_some(value)
    }

    fn scale_value(self, value: &mut Number, to: Unit) -> Option<(u32, u32)> {
        if self.dimension != to.dimension {
            return None;
        }
        let mut factor = self.scale;
        let mut divisor = to.scale;
        // Move powers of ten without expanding the decimal significand.
        while factor.is_multiple_of(10) {
            factor /= 10;
            value.places -= 1
        }
        while divisor.is_multiple_of(10) {
            divisor /= 10;
            value.places += 1
        }
        Some((factor, divisor))
    }

    pub fn convert(self, mut value: Number, to: Unit) -> Option<Number> {
        let (factor, divisor) = self.scale_value(&mut value, to)?;
        if factor == divisor {
            return Some(value);
        }
        let (factor, mut divisor) = (i128::from(factor), i128::from(divisor));
        let common = gcd(factor, divisor);
        value.raw = value.raw.checked_mul(factor / common)?;
        divisor /= common;
        let common = gcd(value.raw, divisor);
        value.raw /= common;
        divisor /= common;
        // A repeating decimal cannot be rendered exactly.
        while divisor > 1 {
            let base = gcd(10, divisor);
            if base == 1 {
                return None;
            }
            divisor /= base;
            value.raw = value.raw.checked_mul(10 / base)?;
            value.places += 1;
        }
        Some(value)
    }
}

fn gcd(mut a: i128, mut b: i128) -> i128 {
    while b != 0 {
        (a, b) = (b, a % b)
    }
    a
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keep_the_declared_dimension_and_never_round() {
        let description = normalize("所要時間（秒）");
        let (label, stored) = definition(&description).unwrap();
        assert_eq!(label, "所要時間");
        let minutes = named("min").unwrap();
        let value = Number::parse("45").unwrap();
        assert_eq!(stored.convert(value, minutes).unwrap().decimal(), "0.75");
        assert!(stored.convert(value, named("m").unwrap()).is_none());
        assert!(
            stored
                .convert(Number::parse("1").unwrap(), minutes)
                .is_none()
        );
    }

    #[test]
    fn decimal_scales_preserve_significant_digits_and_decline_other_ratios() {
        let mm = named("mm").unwrap();
        let km = named("km").unwrap();
        for (from, to, literal, expected) in [
            (mm, km, "1200", "0.0012"),
            (km, mm, "0.000125", "125"),
            (km, mm, "0.0012", "1200"),
            (mm, km, "0", "0"),
            (
                mm,
                km,
                "0.000000000000000000000000000000000001",
                "0.000000000000000000000000000000000000000001",
            ),
        ] {
            let value = Number::parse(literal).unwrap();
            assert_eq!(from.convert_decimal(value, to).unwrap().decimal(), expected);
        }
        let sixty = Number::parse("60").unwrap();
        assert!(
            named("s")
                .unwrap()
                .convert_decimal(sixty, named("min").unwrap())
                .is_none()
        );
        assert!(mm.convert_decimal(sixty, named("mg").unwrap()).is_none());
    }

    #[test]
    fn ordinary_words_can_change_case_without_renaming_codes() {
        assert!(same_name("Shipping Box", "shipping box"));
        assert!(same_name("Panel AB", "panel AB"));
        for label in ["panel ab", "Panel Ab", "panel aB"] {
            assert!(!same_name("Panel AB", label));
        }
        assert!(!same_name("AX-17", "ax-17"));
    }

    #[test]
    fn only_fold_the_separator_in_a_description() {
        let (name, unit) = definition("AX-17 Mass In Kilograms").unwrap();
        assert_eq!((name, unit.symbol), ("AX-17 Mass", "kg"));
        assert!(definition("AX-17 Mass In KG").is_none());
    }

    #[test]
    fn ambiguous_or_composite_units_are_not_a_source() {
        for label in [
            "Mass in kg or g",
            "Length (m/s)",
            "Volume (mL) in L",
            "Distance",
            "Weight (KG)",
        ] {
            assert!(definition(label).is_none(), "{label}");
        }
    }
}
