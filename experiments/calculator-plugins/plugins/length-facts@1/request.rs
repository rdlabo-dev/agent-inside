use super::types::{Mention, Quantity, Scope};
use crate::{types::Dimension::Length, unit};

// Check the original separators before folding full-width ASCII.
pub(super) fn single_clause(text: &str) -> Option<&str> {
    let clause = text
        .trim()
        .trim_end_matches(['。', '.', '!', '?', '！', '？'])
        .trim();
    if clause.contains([
        '。', '！', '？', '!', '?', '、', '，', ',', ';', '；', '\n', '\r',
    ]) || clause.match_indices('.').any(|(i, _)| {
        let bytes = clause.as_bytes();
        i == 0
            || !bytes[i - 1].is_ascii_digit()
            || !bytes.get(i + 1).is_some_and(u8::is_ascii_digit)
    }) {
        return None;
    }
    Some(clause)
}

pub(super) fn resolve<'a>(
    clause: &'a str,
    label: &str,
    definition: &str,
) -> Option<(Quantity<'a>, Option<Mention>)> {
    let q = quantity(clause)?;
    let mut scopes = mentioned_scopes(clause);
    let scope = scopes.next();
    if scopes.next().is_some()
        || negated(q.before)
        || !applies(&q, label, definition, scope.as_ref().map(|x| x.1))
    {
        return None;
    }
    Some((q, scope))
}

fn applies(q: &Quantity<'_>, label: &str, definition: &str, scope: Option<&str>) -> bool {
    let clause = q.before.trim().to_ascii_lowercase();
    if q.operator.is_none() {
        // A size can describe the piece while the question asks for its
        // diameter or price. Require a request to cut or supply it.
        let intent = clause.strip_suffix(" continuous").unwrap_or(&clause);
        let piece = q.after == "piece"
            && matches!(
                intent,
                "which rolls can supply a"
                    | "which roll can supply a"
                    | "can i cut a"
                    | "can we cut a"
            );
        let part = matches!(
            clause.as_str(),
            "今の残りから" | "残りから" | "この残りから"
        ) && matches!(q.after, "取れますか" | "取れる" | "取れます");
        return scope.is_none()
            && !negated(q.after)
            && (piece || part || clause.is_empty() && finished(q.after));
    }
    let head = clause.strip_suffix(['が', 'は']).unwrap_or(&clause);
    let name = head
        .strip_suffix(" of")
        .or_else(|| head.strip_suffix(" is"))
        .unwrap_or(head);
    let direct = name.eq_ignore_ascii_case(label) || scope == Some(name);
    if !(direct || clause.is_empty() && scope.is_none()) {
        return false;
    }
    if finished(q.after) {
        return true;
    }
    // An open-ended suffix after a Japanese noun also hid corrections
    // without punctuation. Require the request to end at the selection.
    let Some(subject) = q.after.strip_prefix('の') else {
        return false;
    };
    let noun = subject
        .strip_suffix("を選んで")
        .or_else(|| subject.strip_suffix('は'))
        .unwrap_or(subject);
    !negated(subject)
        && (direct && noun == "もの"
            || definition
                .split_once('の')
                .is_some_and(|(given, _)| given == noun)
                && label
                    .rsplit_once('の')
                    .is_some_and(|(given, _)| given == noun))
}

fn finished(tail: &str) -> bool {
    matches!(
        tail.trim(),
        "" | "ですか" | "ある" | "のもの" | "のものは" | "教えて" | "教えてください" | "表示して"
    )
}

fn mentioned_scopes(question: &str) -> impl Iterator<Item = Mention> {
    let question = question.to_ascii_lowercase();
    [
        (Scope::Total, "全長", "total length"),
        (Scope::Usable, "有効長", "usable length"),
    ]
    .into_iter()
    .filter_map(move |(scope, ja, en)| {
        if question.contains(ja) {
            Some((scope, ja, "は未記載"))
        } else if question.match_indices(en).any(|(i, _)| {
            !question[..i].ends_with(|c: char| c.is_ascii_alphabetic())
                && !question[i + en.len()..].starts_with(|c: char| c.is_ascii_alphabetic())
        }) {
            Some((scope, en, " not reported"))
        } else {
            None
        }
    })
}

fn separate(text: &str, marker: &str) -> bool {
    text.get(..text.len().saturating_sub(marker.len()))
        .is_some_and(|head| {
            text[head.len()..].eq_ignore_ascii_case(marker)
                && !head.ends_with(|c: char| c.is_ascii_alphanumeric() || c == '_')
        })
}

const COMPARISONS: [(&str, &str, &str); 4] = [
    ("at least", "以上", ">="),
    ("at most", "以下", "<="),
    ("over", "超", ">"),
    ("under", "未満", "<"),
];

// Trim a single comparison and keep both sides so callers check the
// subject and scope without parsing the number or its neighbours again.
fn comparison<'a>(
    left: &'a str,
    right: &'a str,
) -> Option<(&'a str, Option<&'static str>, &'a str)> {
    let left = left.trim_end();
    let right = right.trim_start();
    let mut choices = COMPARISONS.into_iter().filter_map(|(word, suffix, op)| {
        let head = if separate(left, word) {
            Some(&left[..left.len() - word.len()])
        } else {
            left.strip_suffix(op)
        };
        let tail = right.strip_prefix(suffix);
        (head.is_some() || tail.is_some()).then(|| {
            (
                head.unwrap_or(left).trim_end(),
                Some(op),
                tail.unwrap_or(right).trim_start(),
            )
        })
    });
    let item = choices.next().unwrap_or((left, None, right));
    choices.next().is_none().then_some(item)
}

// Callers must account for both sides of the match, including any qualifiers.
fn quantity(text: &str) -> Option<Quantity<'_>> {
    let mut rest = text;
    let mut found = None;
    while let Some(i) = rest.find(|c: char| c.is_ascii_digit()) {
        let number = &rest[i..];
        let left = &text[..text.len() - number.len()];
        rest = number.trim_start_matches(|c: char| c.is_ascii_digit() || c == '.');
        // A serial such as B42 does not supply a quantity. An additional
        // number, even in a different unit, can change the operation.
        if left.ends_with(|c: char| c.is_ascii_alphabetic()) {
            continue;
        }
        let (unit, tail) = unit::split(rest.trim_start_matches([' ', '\t']))?;
        let amount = &number[..number.len() - rest.len()];
        let (before, operator, after) = comparison(left, tail)?;
        if unit.dimension != Length || found.is_some() {
            return None;
        }
        if operator.is_some() {
            let tail = after.to_ascii_lowercase();
            if COMPARISONS
                .iter()
                .any(|&(en, ja, op)| tail.contains(ja) || tail.contains(op) || tail.contains(en))
            {
                return None;
            }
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
        .any(|n| s.contains(n))
}
