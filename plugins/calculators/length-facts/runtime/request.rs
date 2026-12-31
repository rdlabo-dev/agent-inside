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
        .trim_end_matches(['。', '.', '!', '?', '！', '？'])
        .trim();
    if clause.matches('、').count() > 1
        || clause.contains(['。', '！', '？', '!', '?', '，', ',', ';', '；', '\n', '\r'])
        || clause.match_indices('.').any(|(i, _)| {
            let bytes = clause.as_bytes();
            i == 0
                || !bytes[i - 1].is_ascii_digit()
                || !bytes.get(i + 1).is_some_and(u8::is_ascii_digit)
        })
    {
        return None;
    }
    Some(clause)
}

pub(super) fn resolve<'a>(clause: &'a str, field: &Field<'_>) -> Option<(Quantity<'a>, Evidence)> {
    let q = quantity(clause)?;
    let requested = requested(&q, field)?;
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
    if q.operator.is_some() && !q.after.is_empty() {
        let tail = q.after.to_ascii_lowercase();
        if COMPARISONS.iter().any(|&(en, ja, op)| {
            contains_phrase(&tail, ja) || contains_phrase(&tail, op) || contains_phrase(&tail, en)
        }) {
            return None;
        }
    }
    Some((q, evidence))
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
    let head = clause
        .strip_suffix(['が', 'は', '、'])
        .or_else(|| clause.strip_suffix("って"))
        .unwrap_or(clause)
        .trim_end();
    let head = prefix(head, &["is ", "does ", "will "]).unwrap_or(head);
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
    let subject = subject.strip_suffix(['を', 'は']).unwrap_or(subject);
    prefix(subject, &["の", "ある"]).unwrap_or(subject)
}

// Only a remaining roll length can support a request to cut a piece.
fn cut_request(q: &Quantity<'_>, field: &Field<'_>) -> Option<Field<'static>> {
    let before = q.before.trim().to_ascii_lowercase();
    let intent = before.strip_suffix(" continuous").unwrap_or(&before);
    let cut = match intent {
        "which rolls can supply a" | "which roll can supply a" => q.after == "piece",
        "can i cut a" | "can we cut a" => q.after == "piece from the roll",
        "このロールの残りから" | "ロールの残りから" => {
            matches!(q.after, "取れますか" | "取れる" | "取れます")
        }
        _ => false,
    };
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
        && !head.ends_with(|c: char| c.is_ascii_alphanumeric() || c == '_'))
    .then_some(head)
}

const COMPARISONS: [(&str, &str, &str); 8] = [
    ("at least", "以上", ">="),
    ("at most", "以下", "<="),
    ("over", "超", ">"),
    ("under", "未満", "<"),
    ("longer than", "より長い", ">"),
    ("shorter than", "より短い", "<"),
    ("more than", "を超える", ">"),
    ("less than", "を下回る", "<"),
];

// Trim a single comparison and keep both sides so callers check the
// subject and scope without parsing the number or its neighbours again.
fn comparison<'a>(
    left: &'a str,
    right: &'a str,
) -> Option<(&'a str, Option<&'static str>, &'a str)> {
    let left = left.trim_end();
    let right = right.trim_start();
    // Recognize inclusive bounds before their strict suffixes.
    for (phrase, op) in [
        ("no more than", "<="),
        ("no less than", ">="),
        ("exceed", ">"),
        ("exceeds", ">"),
    ] {
        if let Some(head) = before_marker(left, phrase) {
            return Some((head.trim_end(), Some(op), right));
        }
    }
    for (word, op) in [
        ("以内", "<="),
        ("を超えますか", ">"),
        ("を下回りますか", "<"),
    ] {
        if let Some(tail) = right.strip_prefix(word) {
            return Some((left, Some(op), tail.trim_start()));
        }
    }
    let mut choices = COMPARISONS.into_iter().filter_map(|(word, suffix, op)| {
        let head = before_marker(left, word);
        let tail = right.strip_prefix(suffix);
        (head.is_some() || tail.is_some()).then(|| {
            (
                head.unwrap_or(left).trim_end(),
                Some(op),
                tail.unwrap_or(right).trim_start(),
            )
        })
    });
    if let Some(item) = choices.next() {
        return choices.next().is_none().then_some(item);
    }
    if let Some(op) = COMPARISONS
        .iter()
        .map(|item| item.2)
        .find(|op| left.ends_with(op))
    {
        return Some((left.strip_suffix(op)?.trim_end(), Some(op), right));
    }
    Some(match right.to_ascii_lowercase().as_str() {
        "or longer" | "or more" => (left, Some(">="), ""),
        "or shorter" | "or less" => (left, Some("<="), ""),
        _ => (left, None, right),
    })
}

// Callers must account for both sides of the match, including any qualifiers.
fn quantity(text: &str) -> Option<Quantity<'_>> {
    let mut rest = text;
    let mut found = None;
    while let Some(i) = rest.find(|c: char| c.is_ascii_digit()) {
        let number = rest.get(i..)?;
        let left = text.get(..text.len() - number.len())?;
        rest = number.trim_start_matches(|c: char| c.is_ascii_digit() || c == '.');
        // A serial such as B42 does not supply a quantity. An additional
        // number, even in a different unit, can change the operation.
        if left.ends_with(|c: char| c.is_ascii_alphabetic()) {
            continue;
        }
        let suffix = rest.trim_start_matches([' ', '\t']);
        let (unit, tail) = unit::split(suffix)?;
        let amount = number.get(..number.len() - rest.len())?;
        let (before, operator, after) = comparison(left, tail)?;
        if unit.dimension != Length || found.is_some() {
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
    s.split(|c: char| !c.is_ascii_alphabetic()).any(|word| {
        ["not", "no", "never"]
            .iter()
            .any(|n| word.eq_ignore_ascii_case(n))
    }) || ["ない", "なく", "ません", "ず", "n't", "n’t"]
        .iter()
        .any(|n| contains_phrase(s, n))
}
