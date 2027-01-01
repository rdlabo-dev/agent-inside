//! Per-read length facts for a known subject, never a group or eligibility decision.
mod request;
#[cfg(test)]
mod tests;
mod types;

use crate::types::{Dimension::Length, Measurement, Number, Prefix, Unit};
use crate::unit;
use alloc::{borrow::ToOwned, string::String, vec::Vec};
use types::{Check, Evidence, Field, Scope};

pub(crate) fn applicable(question: &str) -> bool {
    request::quantity(question).is_some()
}

pub(crate) fn matches_field(question: &str, field: &str, description: &str) -> bool {
    // Leave plausible but incomplete fields in contention. Otherwise the
    // first fully described length could win solely because of its wording.
    check(question, field, description, false).is_some()
}

// Both entry points use only the question and public schema to select a
// field. A value in a different column says nothing about this one.
fn check(question: &str, field: &str, description: &str, multiple: bool) -> Option<Check> {
    let definition = unit::normalize(description);
    let (label, stored) = source(field, &definition)?;
    let question = unit::normalize(request::single_clause(question)?);
    let (question, label, prefix) = unit::subjects(&question, label);
    let (target, mut evidence) = request::resolve(question, &subject(label)?)?;
    if prefix == Prefix::SourceOnly || (prefix == Prefix::Shared && multiple) {
        evidence = Evidence::Possible;
    }
    let amount = Number::parse(target.amount)?;
    Some(Check {
        evidence,
        stored,
        target: target.unit,
        comparison: target
            .operator
            .map(|op| (op, amount, target.amount.to_owned())),
    })
}

pub(crate) fn calculate(input: &Measurement<'_>) -> Option<Vec<String>> {
    if input.values.is_empty() {
        return None;
    }
    // A key that cannot be printed safely can still be a competing
    // measurement. Only apply this restriction when rendering the fact.
    let field = input.field;
    if field.is_empty()
        || !field
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-') || japanese_letter(c))
    {
        return None;
    }
    let check = check(
        input.question,
        field,
        input.description,
        input.values.len() > 1,
    )?;
    if matches!(check.evidence, Evidence::Possible)
        || (check.comparison.is_none() && check.stored == check.target)
    {
        return None;
    }
    let symbol = check.target.symbol;
    let mut output = Vec::with_capacity(input.values.len());
    for value in input.values {
        let number = check
            .stored
            .convert_decimal(Number::parse(value)?, check.target)?;
        if let Some((op, amount, literal)) = &check.comparison {
            let pass = satisfies(number, op, *amount)?;
            let result = if pass { ": true" } else { ": false" };
            output.push(String::from(field) + "(" + symbol + ")" + op + literal + result);
            continue;
        }
        output.push(String::from(field) + "=" + &number.decimal() + symbol);
    }
    Some(output)
}

// Compare only the scale difference. Overflow abstains for the whole batch.
fn satisfies(value: Number, op: &str, bound: Number) -> Option<bool> {
    let difference = bound.places - value.places;
    // The scale factor itself must fit in i128, even for zero.
    if difference.unsigned_abs() > 38 {
        return None;
    }
    let (mut left, mut right) = (value.raw, bound.raw);
    let scaled = if difference > 0 {
        &mut left
    } else {
        &mut right
    };
    // Check the decimal shift before multiplying. This also avoids a
    // general wide multiplication routine in the small Wasm package.
    for _ in 0..difference.unsigned_abs() {
        if scaled.unsigned_abs() > i128::MAX as u128 / 10 {
            return None;
        }
        *scaled *= 10;
    }
    match op {
        ">=" => Some(left >= right),
        "<=" => Some(left <= right),
        ">" => Some(left > right),
        "<" => Some(left < right),
        _ => None,
    }
}

fn source<'a>(field: &str, definition: &'a str) -> Option<(&'a str, Unit)> {
    let text = definition.trim().trim_end_matches(['。', '.'].as_slice());
    let text = text
        .strip_prefix(field)
        .and_then(|s| {
            s.strip_prefix(" is ")
                .or_else(|| s.trim_start().strip_prefix('は'))
        })
        .unwrap_or(text);
    unit::definition(text).filter(|(_, unit)| unit.dimension == Length)
}

fn prefix<'a>(text: &'a str, words: &[&str]) -> Option<&'a str> {
    words.iter().find_map(|word| {
        let (head, rest) = text.split_at_checked(word.len())?;
        head.eq_ignore_ascii_case(word).then_some(rest)
    })
}

fn suffix<'a>(text: &'a str, words: &[&str]) -> Option<&'a str> {
    words.iter().find_map(|word| {
        let (rest, tail) = text.split_at_checked(text.len().checked_sub(word.len())?)?;
        tail.eq_ignore_ascii_case(word).then_some(rest)
    })
}

fn without_article(text: &str) -> &str {
    prefix(text, &["a ", "an ", "the ", "each ", "this "]).unwrap_or(text)
}

// Use the same grammar for a schema label and a named length in the question.
fn subject(label: &str) -> Option<Field<'_>> {
    if !label.is_ascii() {
        return japanese(label);
    }
    let label = without_article(label);
    let (scope, phrase) = unit::split_first(label, " ")
        .and_then(|(word, rest)| Some((scope_word(word)?, rest)))
        .unwrap_or((Scope::Unspecified, label));
    if phrase.eq_ignore_ascii_case("length") {
        return Some(Field { noun: None, scope });
    }
    let (scope, noun) = if let Some(noun) = prefix(phrase, &["length of "]) {
        (scope, noun)
    } else {
        let stem = suffix(phrase, &[" length"])?;
        // A noun can precede the qualifier, as in "rope total length".
        unit::split_last(stem, " ")
            .filter(|_| scope == Scope::Unspecified)
            .and_then(|(noun, word)| Some((scope_word(word)?, noun)))
            .unwrap_or((scope, stem))
    };
    measured(scope, without_article(noun))
}

fn scope_word(word: &str) -> Option<Scope> {
    [
        ("total", Scope::Total),
        ("overall", Scope::Total),
        ("usable", Scope::Usable),
        ("remaining", Scope::Remaining),
        ("end-to-end", Scope::EndToEnd),
    ]
    .into_iter()
    .find_map(|(label, scope)| word.eq_ignore_ascii_case(label).then_some(scope))
}

fn object_word(word: &str) -> bool {
    !word.is_empty()
        && word.bytes().all(|c| c.is_ascii_alphabetic())
        && scope_word(word).is_none()
        && ![
            "combined",
            "diameter",
            "length",
            "and",
            "or",
            "average",
            "approximate",
            "estimated",
            "minimum",
            "maximum",
            "previous",
            "original",
            "yesterday",
            "prior",
        ]
        .iter()
        .any(|w| word.eq_ignore_ascii_case(w))
}

fn japanese_letter(c: char) -> bool {
    matches!(c, 'ぁ'..='ゖ' | 'ァ'..='ヺ' | 'ー' | '一'..='鿿')
}

fn japanese(label: &str) -> Option<Field<'_>> {
    let (head, scope) = [
        ("全長", Scope::Total),
        ("有効長", Scope::Usable),
        ("残量", Scope::Remaining),
        ("残長", Scope::Remaining),
        ("残りの長さ", Scope::Remaining),
        ("残り長さ", Scope::Remaining),
        ("長さ", Scope::Unspecified),
    ]
    .iter()
    .find_map(|(term, scope)| Some((label.strip_suffix(*term)?, *scope)))?;
    if head.is_empty() {
        return Some(Field { noun: None, scope });
    }
    // Both ロープの全長 and the compound ロープ全長 describe the same scope.
    let noun = head
        .strip_suffix(['の', '、', 'は', 'が'].as_slice())
        .unwrap_or(head);
    measured(scope, noun)
}

// Only short literal phrases are searched. Exact UTF-8 bytes preserve case and word order.
fn contains_phrase(text: &str, phrase: &str) -> bool {
    phrase.is_empty() || unit::split_first(text, phrase).is_some()
}

fn measured(scope: Scope, noun: &str) -> Option<Field<'_>> {
    if noun.is_ascii() {
        if !match unit::split_first(noun, " ") {
            Some((first, second)) => object_word(first) && object_word(second),
            None => object_word(noun),
        } {
            return None;
        }
    } else if noun.is_empty()
        || noun.contains(['は', 'を', 'が'].as_slice())
        || !noun.chars().all(japanese_letter)
        || [
            "合計",
            "平均",
            "全長",
            "有効長",
            "直径",
            "内径",
            "外径",
            "残量",
            "残長",
            "前回",
            "昨日",
            "当初",
            "最大",
            "最小",
            "推定",
        ]
        .iter()
        .any(|s| contains_phrase(noun, s))
    {
        return None;
    }
    Some(Field {
        noun: Some(noun),
        scope,
    })
}
