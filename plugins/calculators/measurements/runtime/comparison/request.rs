use super::super::conversion;
use super::{
    contains_phrase, measured, prefix, subject, suffix,
    types::{Evidence, Field, Quantity, Scope},
    without_article,
};
use crate::{
    types::Dimension::Length,
    unit::{self, same_name},
};

// Check the original separators before folding full-width ASCII.
pub(super) fn single_clause(text: &str) -> Option<&str> {
    let clause = text
        .trim()
        .trim_end_matches(['。', '.', '!', '?', '！', '？'].as_slice())
        .trim();
    let mut pauses = 0;
    let bytes = clause.as_bytes();
    for (i, ch) in clause.char_indices() {
        match ch {
            '、' => {
                pauses += 1;
                if pauses > 1 {
                    return None;
                }
            }
            '。' | '！' | '？' | '!' | '?' | '，' | ',' | ';' | '；' | '\n' | '\r' => {
                return None;
            }
            '.' if i == 0
                || !bytes[i - 1].is_ascii_digit()
                || !bytes.get(i + 1).is_some_and(u8::is_ascii_digit) =>
            {
                return None;
            }
            _ => (),
        }
    }
    Some(clause)
}

// Remove question framing only. Keep qualifiers such as "gross" and "remaining".
fn question_head(clause: &str) -> &str {
    let head = clause
        .strip_suffix(['が', 'は', '、'].as_slice())
        .or_else(|| clause.strip_suffix("って"))
        .unwrap_or(clause)
        .trim_end();
    prefix(head, &["is ", "does ", "will "]).unwrap_or(head)
}

pub(super) fn resolve(q: &Quantity<'_>, label: &str) -> Option<Evidence> {
    if q.unit.dimension != Length {
        // Units alone do not distinguish capacity from remaining volume.
        // Never drop a qualifier or borrow the length-specific cut grammar.
        q.operator?;
        let name = without_article(question_head(q.before));
        if !matches!(q.after, "" | "ですか" | "か" | "かな") {
            return None;
        }
        if q.before.is_empty() || same_name(name, label) {
            return Some(Evidence::Confirmed);
        }
        return conversion::may_describe(name, label, q.unit.dimension)
            .then_some(Evidence::Possible);
    }
    let field = subject(label)?;
    let requested = requested(q, &field)?;
    let mut evidence = Evidence::Confirmed;
    if requested.scope != Scope::Unspecified && requested.scope != field.scope {
        if field.scope != Scope::Unspecified {
            return None;
        }
        evidence = Evidence::Possible;
    }
    if let Some(name) = requested.noun {
        match field.noun {
            Some(other) if !same_name(name, other) => return None,
            None => evidence = Evidence::Possible,
            _ => {}
        }
    }
    // Only scan for negation and competing comparisons after the field
    // and the complete request match. Long unrelated clauses stop above.
    if negated(q.before) || negated(q.after) {
        return None;
    }
    if q.operator.is_some()
        && !q.after.is_empty()
        && COMPARISONS.iter().any(|&(en, ja, op)| {
            contains_phrase(q.after, ja)
                || contains_phrase(q.after, op)
                || unit::split_phrase(q.after, en).is_some_and(|(head, tail)| {
                    !head.as_bytes().last().is_some_and(u8::is_ascii_alphabetic)
                        && !tail.as_bytes().first().is_some_and(u8::is_ascii_alphabetic)
                })
        })
    {
        return None;
    }
    Some(evidence)
}

fn requested<'a>(q: &Quantity<'a>, field: &Field<'_>) -> Option<Field<'a>> {
    if q.operator.is_none() {
        return cut_request(q, field);
    }
    let clause = q.before.trim();
    let clause = prefix(clause, &["please "]).unwrap_or(clause);
    if let Some(list) = prefix(
        clause,
        &["which ", "show me ", "show ", "list ", "find ", "select "],
    ) {
        return selection(list, q.after, field);
    }
    let head = question_head(clause);
    let head = prefix(head, &["my ", "この", "どの"]).unwrap_or_else(|| without_article(head));

    // A qualifier after the bound still belongs to the requested object.
    if let Some(kind) = prefix(q.after, &["of "]) {
        if let Some(noun) = suffix(head, &[" give me", " have"]) {
            return with_object(named_length(kind)?, noun);
        }
        if head.eq_ignore_ascii_case("do i get") || head.eq_ignore_ascii_case("can i get") {
            let (kind, from) = unit::split_phrase(kind, " from ")?;
            return with_object(named_length(kind)?, without_article(from));
        }
        return None;
    }
    if let Some(kind) = prefix(q.after, &["in "]) {
        return with_object(named_length(kind)?, head);
    }
    if q.after.eq_ignore_ascii_case("long overall") {
        return measured(Scope::Total, head);
    }
    if q.after.eq_ignore_ascii_case("long") {
        return measured(Scope::Unspecified, head);
    }
    let name = suffix(head, &[" is"]).unwrap_or(head);
    let request = if clause.is_empty() {
        Field {
            noun: None,
            scope: Scope::Unspecified,
        }
    } else {
        named_length(name).or_else(|| measured(Scope::Unspecified, head))?
    };
    let noun = japanese_ending(q.after);
    match noun {
        "" | "もの" | "物" => Some(request),
        _ => with_object(request, noun),
    }
}

fn japanese_ending(tail: &str) -> &str {
    // Consume the whole ending so a correction after a noun cannot be lost.
    let tail = suffix(tail, &["ですか", "かな", "ますか", "ください"]).unwrap_or(tail);
    let subject = suffix(
        tail,
        &[
            "選んで",
            "教えて",
            "見せて",
            "あり",
            "に収まる",
            "に収まってる",
            "に収まり",
            "表示して",
            "どれ",
            "ありますか",
        ],
    )
    .unwrap_or(tail);
    let subject = subject
        .strip_suffix(['を', 'は'].as_slice())
        .unwrap_or(subject);
    prefix(subject, &["の", "ある"]).unwrap_or(subject)
}

// Only a remaining roll length can support a request to cut a piece.
fn cut_request(q: &Quantity<'_>, field: &Field<'_>) -> Option<Field<'static>> {
    let before = q.before.trim();
    let intent = suffix(before, &[" continuous"]).unwrap_or(before);
    let cut = [
        ("which rolls can supply a", "piece"),
        ("which roll can supply a", "piece"),
        ("can i cut a", "piece from the roll"),
        ("can we cut a", "piece from the roll"),
    ]
    .iter()
    .any(|(start, end)| intent.eq_ignore_ascii_case(start) && q.after == *end)
        || ["このロールの残りから", "ロールの残りから"].contains(&intent)
            && ["取れますか", "取れる", "取れます"].contains(&q.after);
    cut.then_some(Field {
        scope: Scope::Remaining,
        noun: Some(if field.noun == Some("ロール") {
            "ロール"
        } else {
            "roll"
        }),
    })
}

fn named_length(name: &str) -> Option<Field<'_>> {
    subject(suffix(name, &[" of"]).unwrap_or(name))
}

fn with_object<'a>(request: Field<'a>, noun: &'a str) -> Option<Field<'a>> {
    if request.noun.is_some_and(|other| !same_name(noun, other)) {
        return None;
    }
    measured(request.scope, noun)
}

fn selection<'a>(list: &'a str, after: &str, field: &Field<'_>) -> Option<Field<'a>> {
    let list = without_article(prefix(list, &["of "]).unwrap_or(list));
    let scoped = [" have ", " has ", " with "]
        .iter()
        .find_map(|verb| unit::split_phrase(list, verb));
    let (objects, request) = if let Some((objects, name)) = scoped {
        if !after.is_empty() {
            return None;
        }
        (objects, named_length(name)?)
    } else {
        if !length_ending(after) {
            return None;
        }
        let objects = suffix(list, &[" that are", " that is", " are", " is"]).unwrap_or(list);
        (
            objects,
            Field {
                noun: None,
                scope: Scope::Unspecified,
            },
        )
    };
    let noun = objects
        .strip_suffix('s')
        .filter(|single| field.noun.is_some_and(|n| same_name(single, n)))
        .unwrap_or(objects);
    with_object(request, noun)
}

fn length_ending(tail: &str) -> bool {
    tail.is_empty() || tail.eq_ignore_ascii_case("long") || tail.eq_ignore_ascii_case("in length")
}

fn before_marker<'a>(text: &'a str, marker: &str) -> Option<&'a str> {
    let (head, tail) = text.split_at_checked(text.len().checked_sub(marker.len())?)?;
    (tail.eq_ignore_ascii_case(marker)
        && !head
            .as_bytes()
            .last()
            .is_some_and(|b| b.is_ascii_alphanumeric() || *b == b'_'))
    .then_some(head)
}

const COMPARISONS: [(&str, &str, &str); 8] = [
    ("at least", "以上", ">="),
    ("at most", "以下", "<="),
    ("over", "超", ">"),
    ("under", "未満", "<"),
    ("more than", "を超える", ">"),
    ("less than", "を下回る", "<"),
    ("longer than", "より長い", ">"),
    ("shorter than", "より短い", "<"),
];

// Trim a single comparison and keep both sides so callers check the
// subject and scope without parsing the number or its neighbours again.
fn comparison<'a>(
    length: bool,
    left: &'a str,
    right: &'a str,
) -> Option<(&'a str, Option<&'static str>, &'a str)> {
    let left = left.trim_end();
    let right = right.trim_start();
    // Recognize inclusive bounds before their strict suffixes.
    for &(phrase, op) in &[
        ("no more than", "<="),
        ("no less than", ">="),
        ("exceed", ">"),
        ("exceeds", ">"),
    ] {
        if let Some(head) = before_marker(left, phrase) {
            return Some((head.trim_end(), Some(op), right));
        }
    }
    for &(word, op) in &[
        ("以内", "<="),
        ("を超えますか", ">"),
        ("を下回りますか", "<"),
    ] {
        if let Some(tail) = right.strip_prefix(word) {
            return Some((left, Some(op), tail.trim_start()));
        }
    }
    let mut selected = None;
    // The final two entries describe physical length only.
    for &(word, suffix, op) in if length {
        &COMPARISONS[..]
    } else {
        &COMPARISONS[..6]
    } {
        let head = before_marker(left, word);
        let tail = right.strip_prefix(suffix);
        if head.is_some() || tail.is_some() {
            if selected.is_some() {
                return None;
            }
            selected = Some((
                head.unwrap_or(left).trim_end(),
                Some(op),
                tail.unwrap_or(right).trim_start(),
            ));
        }
    }
    if selected.is_some() {
        return selected;
    }
    for &(_, _, op) in &COMPARISONS {
        if let Some(head) = left.strip_suffix(op) {
            return Some((head.trim_end(), Some(op), right));
        }
    }
    for &(phrase, op) in &[
        ("or longer", ">="),
        ("or more", ">="),
        ("or shorter", "<="),
        ("or less", "<="),
    ] {
        if (length || matches!(phrase, "or more" | "or less")) && right.eq_ignore_ascii_case(phrase)
        {
            return Some((left, Some(op), ""));
        }
    }
    Some((left, None, right))
}

// Callers must account for both sides of the match, including any qualifiers.
pub(super) fn quantity(text: &str) -> Option<Quantity<'_>> {
    let mut rest = text;
    let mut found = None;
    while let Some(i) = rest.as_bytes().iter().position(u8::is_ascii_digit) {
        let number = rest.get(i..)?;
        let left = text.get(..text.len() - number.len())?;
        let len = number
            .bytes()
            .take_while(|b| b.is_ascii_digit() || *b == b'.')
            .count();
        rest = number.get(len..)?;
        // A serial such as B42 does not supply a quantity. An additional
        // number, even in a different unit, can change the operation.
        if left.as_bytes().last().is_some_and(u8::is_ascii_alphabetic) {
            continue;
        }
        let suffix = rest.trim_start_matches([' ', '\t'].as_slice());
        let (unit, tail) = unit::split(suffix)?;
        let amount = number.get(..number.len() - rest.len())?;
        let (before, operator, after) = comparison(unit.dimension == Length, left, tail)?;
        if found.is_some() {
            return None;
        }
        found = Some(Quantity {
            unit,
            amount,
            operator,
            before,
            after,
        });
    }
    found
}

// A bare comparison would reverse the meaning of a negated condition.
fn negated(s: &str) -> bool {
    s.as_bytes()
        .split(|c| !c.is_ascii_alphabetic())
        .any(|word| {
            ["not", "no", "never"]
                .iter()
                .any(|n| word.eq_ignore_ascii_case(n.as_bytes()))
        })
        || ["ない", "なく", "ません", "ず", "n't", "n’t"]
            .iter()
            .any(|n| contains_phrase(s, n))
}
