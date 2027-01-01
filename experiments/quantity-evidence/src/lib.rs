//! Conditional arithmetic for an already identified measurement.
//! All alternatives must refer to the same subject, field and observation time.
//!
//! ```
//! use quantity_evidence::{compare, convert, Measurement::AtLeast, Relation::{Ge, Gt}};
//!
//! let reading = [AtLeast("240", "cm")];
//! assert_eq!(compare(&reading, Ge, "2.4", "m"), Some(true));
//! assert_eq!(compare(&reading, Gt, "2.4", "m"), None);
//! assert_eq!(convert(&reading, "m"), None);
//! ```
use std::cmp::Ordering::{self, Equal, Greater, Less};

/// Nonnegative decimal endpoints in one unit. Bounds are inclusive.
#[derive(Clone, Copy)]
pub enum Measurement<'a> {
    Exact(&'a str, &'a str),
    Between(&'a str, &'a str, &'a str),
    AtLeast(&'a str, &'a str),
    Unknown,
}

#[derive(Clone, Copy)]
pub enum Relation {
    Eq,
    Ne,
    Lt,
    Le,
    Gt,
    Ge,
}

/// Compare with a threshold only if every possible value agrees.
pub fn compare(
    readings: &[Measurement<'_>],
    relation: Relation,
    threshold: &str,
    unit: &str,
) -> Option<bool> {
    let (dimension, scale) = base(unit)?;
    let bound = Decimal::parse(threshold, scale)?;
    agree(readings, dimension, |low, high| {
        let first = low.order(bound)?;
        let last = match high {
            Some(end) => end.order(bound)?,
            None => Greater,
        };
        // Endpoints alone miss equality in the interior of a range.
        if first == Less && last == Greater {
            return None;
        }
        let test = |order| match relation {
            Relation::Eq => order == Equal,
            Relation::Ne => order != Equal,
            Relation::Lt => order == Less,
            Relation::Le => order != Greater,
            Relation::Gt => order == Greater,
            Relation::Ge => order != Less,
        };
        let answer = test(first);
        (answer == test(last)).then_some(answer)
    })
}

/// Convert only when the value is unique and has a finite decimal representation.
pub fn convert(readings: &[Measurement<'_>], unit: &str) -> Option<String> {
    let (dimension, scale) = base(unit)?;
    agree(readings, dimension, |low, high| {
        if low.order(high?)? != Equal {
            return None;
        }
        low.render(scale)
    })
}

fn agree<T: PartialEq>(
    readings: &[Measurement<'_>],
    dimension: &str,
    evaluate: impl Fn(Decimal, Option<Decimal>) -> Option<T>,
) -> Option<T> {
    let mut result = None;
    for &reading in readings {
        use Measurement::*;
        let (start, end, unit) = match reading {
            Exact(n, u) => (n, Some(n), u),
            Between(a, b, u) => (a, Some(b), u),
            AtLeast(n, u) => (n, None, u),
            Unknown => return None,
        };
        let (kind, scale) = base(unit)?;
        if kind != dimension {
            return None;
        }
        let low = Decimal::parse(start, scale)?;
        let high = match end {
            Some(n) => {
                let upper = Decimal::parse(n, scale)?;
                if low.order(upper)? == Greater {
                    return None;
                }
                Some(upper)
            }
            None => None,
        };
        let next = evaluate(low, high)?;
        if result.as_ref().is_some_and(|value| *value != next) {
            return None;
        }
        result = Some(next);
    }
    result
}

// Explicit, case-sensitive symbols. No matching of words from a request.
fn base(unit: &str) -> Option<(&'static str, u128)> {
    Some(match unit {
        "mm" => ("mm", 1),
        "cm" => ("mm", 10),
        "m" => ("mm", 1000),
        "km" => ("mm", 1_000_000),
        "mg" => ("mg", 1),
        "g" => ("mg", 1000),
        "kg" => ("mg", 1_000_000),
        "mL" => ("mL", 1),
        "L" => ("mL", 1000),
        "ms" => ("ms", 1),
        "s" => ("ms", 1000),
        "min" => ("ms", 60_000),
        "h" => ("ms", 3_600_000),
        "Wh" => ("Wh", 1),
        "kWh" => ("Wh", 1000),
        _ => return None,
    })
}

// Coefficient in base units times 10^(-places).
#[derive(Clone, Copy)]
struct Decimal {
    coefficient: u128,
    places: u32,
}

impl Decimal {
    fn parse(text: &str, scale: u128) -> Option<Self> {
        let (whole, fraction) = text.split_once('.').unwrap_or((text, ""));
        if whole.is_empty()
            || text.ends_with('.')
            || (whole.len() > 1 && whole.starts_with('0'))
            || text.len() > 39
        {
            return None;
        }
        let mut n = 0u128;
        for digit in whole.bytes().chain(fraction.bytes()) {
            if !digit.is_ascii_digit() {
                return None;
            }
            n = n.checked_mul(10)?.checked_add(u128::from(digit - b'0'))?;
        }
        Some(Self {
            coefficient: n.checked_mul(scale)?,
            places: fraction.len() as u32,
        })
    }

    fn order(self, other: Self) -> Option<Ordering> {
        let scale = self.places.max(other.places);
        let align = |d: Self| {
            d.coefficient
                .checked_mul(10u128.checked_pow(scale - d.places)?)
        };
        Some(align(self)?.cmp(&align(other)?))
    }

    fn render(self, unit: u128) -> Option<String> {
        let mut value = self.coefficient;
        let mut places = self.places as usize;
        if value == 0 {
            return Some("0".into());
        }
        // Each decimal shift is exact. A recurring fraction cannot be resolved within u128.
        while !value.is_multiple_of(unit) {
            value = value.checked_mul(10)?;
            places += 1;
        }
        let mut digits = format!("{:0width$}", value / unit, width = places + 1);
        if places == 0 {
            return Some(digits);
        }
        digits.insert(digits.len() - places, '.');
        Some(digits.trim_end_matches('0').trim_end_matches('.').into())
    }
}
