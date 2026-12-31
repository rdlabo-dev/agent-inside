//! Per-read length facts for a known subject, never a group or eligibility decision.
mod request;
#[cfg(test)]
mod tests;
mod types;

use crate::types::{Dimension::Length, Measurement, Number, Unit};
use crate::unit;
use types::{Field, Scope};

pub(crate) fn calculate(input: &Measurement<'_>) -> Option<Vec<String>> {
    let field = input.field;
    let definition = unit::normalize(input.description);
    let source = source(field, &definition)?;
    let stored = source.unit;
    if input.values.is_empty() || stored.dimension != Length {
        return None;
    }
    let question = unit::normalize(request::single_clause(input.question)?);
    let (target, scope) = request::resolve(&question, source.label, &definition)?;
    let amount = Number::parse(target.amount)?;
    let missing = match scope {
        Some((scope, name, suffix)) if scope != source.scope? => Some(format!(
            "{}({}), {name}{suffix}",
            source.label, stored.symbol
        )),
        _ if stored == target.unit => return None,
        _ => None,
    };
    input
        .values
        .iter()
        .map(|value| {
            let number = Number::parse(value)?;
            if let Some(note) = &missing {
                return Some(note.clone());
            }
            let number = stored.convert(number, target.unit)?;
            let symbol = target.unit.symbol;
            if let Some(op) = target.operator {
                let pass = satisfies(number, op, amount)?;
                return Some(format!("{field}({symbol}){op}{}: {pass}", target.amount));
            }
            Some(format!("{field}={}{symbol}", number.decimal()))
        })
        .collect()
}

// Compare only the scale difference. Overflow abstains for the whole batch.
fn satisfies(value: Number, op: &str, bound: Number) -> Option<bool> {
    let difference = bound.places - value.places;
    let factor = 10_i128.checked_pow(difference.unsigned_abs())?;
    let mut left = value.raw;
    let mut right = bound.raw;
    if difference > 0 {
        left = left.checked_mul(factor)?;
    } else {
        right = right.checked_mul(factor)?;
    }
    match op {
        ">=" => Some(left >= right),
        "<=" => Some(left <= right),
        ">" => Some(left > right),
        "<" => Some(left < right),
        _ => None,
    }
}

fn source<'a>(field: &str, definition: &'a str) -> Option<Field<'a>> {
    if field.is_empty()
        || !field
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_')
    {
        return None;
    }
    let text = definition.trim().trim_end_matches(['。', '.']);
    let text = text
        .strip_prefix(field)
        .and_then(|s| {
            s.strip_prefix(" is ")
                .or_else(|| s.trim_start().strip_prefix('は'))
        })
        .unwrap_or(text);
    let (label, stored) = unit::definition(text)?;
    english(label, stored).or_else(|| japanese(label, stored))
}

fn english(label: &str, unit: Unit) -> Option<Field<'_>> {
    let stem = label
        .strip_prefix("The ")
        .or_else(|| label.strip_prefix("the "))
        .unwrap_or(label);
    let (scope, stem) = match stem.split_once(' ') {
        Some(("Total" | "total", rest)) => (Some(Scope::Total), rest),
        Some(("Usable" | "usable", rest)) => (Some(Scope::Usable), rest),
        _ => (None, stem),
    };
    // A word before "length" could be a qualifier such as "approximate".
    let (kind, entity) = stem.split_once(" of ")?;
    if !kind.eq_ignore_ascii_case("length") {
        return None;
    }
    let noun = entity.strip_prefix("the ").unwrap_or(entity);
    (!noun.is_empty() && noun.bytes().all(|b| b.is_ascii_alphabetic())).then_some(Field {
        label,
        unit,
        scope,
    })
}

fn japanese(label: &str, unit: Unit) -> Option<Field<'_>> {
    let (noun, kind) = label.rsplit_once('の')?;
    let scope = match kind {
        "全長" => Some(Scope::Total),
        "有効長" => Some(Scope::Usable),
        "長さ" => None,
        _ => return None,
    };
    (!noun.is_empty()
        && !noun.contains(['は', 'を', 'が'])
        && noun.chars().all(|c| matches!(c, 'ぁ'..='ヿ' | '一'..='鿿')))
    .then_some(Field { label, unit, scope })
}
