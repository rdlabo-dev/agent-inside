use crate::types::{Dimension, Measurement, Number, Unit};
use crate::unit::{self, same_name};
use alloc::{string::String, vec::Vec};

mod types;
use types::Binding;

const PROPERTIES: [&str; 9] = [
    "長さ",
    "幅",
    "高さ",
    "深さ",
    "厚さ",
    "容量",
    "体積",
    "所要時間",
    "電力量",
];
const WEIGHT_NAMES: [&str; 3] = ["重さ", "重量", "質量"];

/// Include an already-converted column so the host can detect competing sources.
pub(crate) fn matches_field(question: &str, _field: &str, description: &str) -> bool {
    request(question, description).is_some()
}

pub(crate) fn calculate(input: &Measurement<'_>) -> Option<Vec<String>> {
    let (from, to, binding) = request(input.question, input.description)?;
    match binding {
        Binding::Possible => return None,
        Binding::One if input.values.len() != 1 => return None,
        _ => {}
    }
    if from == to || input.values.is_empty() {
        return None;
    }
    input
        .values
        .iter()
        .map(|value| {
            let n = from.convert(Number::parse(value)?, to)?;
            Some(n.decimal() + to.symbol)
        })
        .collect()
}

// Bind the whole question to a public quantity before consulting any values.
fn request(question: &str, description: &str) -> Option<(Unit, Unit, Binding)> {
    let definition = unit::normalize(description);
    let (label, from) = unit::definition(&definition)?;
    if from.dimension != Dimension::Mass && WEIGHT_NAMES.iter().any(|name| label.ends_with(name)) {
        return None;
    }
    let question = unit::normalize(question);
    let text = question
        .trim()
        .trim_end_matches(['?', '。', '!', '.'])
        .trim();
    let (to, binding) = english(text, label).or_else(|| japanese(text, label))?;
    (from.dimension == to.dimension).then_some((from, to, binding))
}

// Keep original SI symbols and any subject codes intact.
fn prefix<'a>(text: &'a str, prefix: &str) -> Option<&'a str> {
    let (head, rest) = text.split_at_checked(prefix.len())?;
    head.eq_ignore_ascii_case(prefix).then_some(rest)
}

// All markers are short, fixed phrases. Keep case and choose the same
// occurrence as split_once or rsplit_once without a general substring search.
fn splits<'a>(text: &'a str, marker: &str) -> impl DoubleEndedIterator<Item = (&'a str, &'a str)> {
    text.as_bytes()
        .windows(marker.len().max(1))
        .enumerate()
        .filter(move |(_, part)| *part == marker.as_bytes())
        .filter_map(move |(i, _)| Some((text.get(..i)?, text.get(i + marker.len()..)?)))
}

fn english_request(text: &str) -> Option<(&str, &str, bool)> {
    let body = prefix(text, "can you ")
        .or_else(|| prefix(text, "could you "))
        .unwrap_or(text);
    let body = prefix(body, "please ").unwrap_or(body);
    if let Some(rest) = prefix(body, "how many ") {
        if let Some((word, subject)) = splits(rest, " does ").next() {
            return Some((subject.strip_suffix(" weigh")?, word, true));
        }
        let (word, noun) = splits(rest, " is ").next()?;
        return Some((noun, word, false));
    }
    let phrase = [
        "what is ",
        "what's ",
        "what’s ",
        "show me ",
        "show ",
        "tell me ",
        "give me ",
        "convert ",
        "express ",
        "i need ",
        "i'd like ",
        "i’d like ",
    ]
    .into_iter()
    .find_map(|intent| prefix(body, intent))
    .unwrap_or(body);
    let (noun, word) = splits(phrase, " in ")
        .next_back()
        .or_else(|| splits(phrase, " to ").next_back())?;
    if let Some(subject) = prefix(noun, "how much does ").or_else(|| prefix(noun, "what does ")) {
        return Some((subject.strip_suffix(" weigh")?, word, true));
    }
    if let Some(subject) = prefix(noun, "how much ") {
        return Some((subject.strip_suffix(" weighs")?, word, true));
    }
    Some((noun, word, false))
}

// A missing subject can never make another column unique or justify a conversion.
fn bind(requested: &str, recorded: &str, each: bool) -> Option<Binding> {
    if same_name(requested, recorded) {
        Some(if each { Binding::Each } else { Binding::One })
    } else if requested.is_empty() || recorded.is_empty() {
        Some(Binding::Possible)
    } else {
        None
    }
}

fn english(text: &str, label: &str) -> Option<(Unit, Binding)> {
    // Capacity is a full-container property. Current contents are a
    // different measurement even if both fields use the same unit.
    if let Some(body) = prefix(text, "how many ")
        && let Some((word, subject)) = splits(body, " does ").next()
        && let Some(subject) = subject
            .strip_suffix(" hold when full")
            .or_else(|| subject.strip_suffix(" hold"))
    {
        let to = unit::named(word)?;
        let (subject, each) = determiner(subject);
        let source = prefix(label, "full ").unwrap_or(label);
        let (name, kind, _) = quantity(source);
        return (to.dimension == Dimension::Volume && kind == "capacity")
            .then_some((to, bind(subject, name, each)?));
    }
    let (noun, word, weigh) = english_request(text)?;
    let (subject, target, each) = if weigh {
        let (subject, each) = determiner(noun);
        (subject, "weight", each)
    } else {
        quantity(noun)
    };
    let (subject, word, each) = match splits(word, " for each ").next() {
        Some((word, name)) if subject.is_empty() && !target.is_empty() && !name.is_empty() => {
            (name, word, true)
        }
        Some(_) => return None,
        None => (subject, word, each),
    };
    let to = unit::named(word.strip_suffix(", please").unwrap_or(word))?;
    let label = if target == "length" && prefix(noun, "how long is ").is_some() {
        prefix(label, "overall ")
            .or_else(|| prefix(label, "total "))
            .unwrap_or(label)
    } else {
        label
    };
    let (source, kind, _) = quantity(label);
    // Colloquial "weigh" can refer to either mass label in a mass unit.
    let weight = |word: &str| matches!(word, "mass" | "weight");
    let compatible = if weight(target) {
        weight(kind) && to.dimension == Dimension::Mass
    } else {
        kind == target
    };
    compatible.then_some((to, bind(subject, source, each)?))
}

fn determiner(phrase: &str) -> (&str, bool) {
    if let Some(rest) = prefix(phrase, "each ") {
        return (rest, true);
    }
    (
        prefix(phrase, "the ")
            .or_else(|| prefix(phrase, "this "))
            .unwrap_or(phrase),
        false,
    )
}

// Parse a known measurement noun in either position, leaving all qualifiers
// and subject codes in place. Title case is common in schema descriptions.
fn quantity(phrase: &str) -> (&str, &str, bool) {
    let (phrase, all) = determiner(phrase);
    let of = unit::split_phrase(phrase, " of ").or_else(|| {
        unit::split_phrase(phrase, " for ").filter(|(_, s)| prefix(s, "each ").is_some())
    });
    let suffix = phrase.rsplit_once(' ');
    for (kind, question) in [
        ("width", Some("how wide is ")),
        ("height", Some("how tall is ")),
        ("length", Some("how long is ")),
        ("depth", Some("how deep is ")),
        ("thickness", Some("how thick is ")),
        ("weight", Some("how heavy is ")),
        ("mass", None),
        ("diameter", None),
        ("volume", None),
        ("capacity", None),
        ("duration", None),
        ("distance", None),
        ("time", None),
        ("energy", None),
    ] {
        let subject = if let Some((name, subject)) = of
            && name.eq_ignore_ascii_case(kind)
        {
            prefix(subject, "a ")
                .or_else(|| prefix(subject, "an "))
                .unwrap_or(subject)
        } else if let Some((subject, name)) = suffix
            && name.eq_ignore_ascii_case(kind)
        {
            subject
                .strip_suffix("'s")
                .or_else(|| subject.strip_suffix("’s"))
                .unwrap_or(subject)
        } else if let Some(subject) = question.and_then(|q| prefix(phrase, q)) {
            subject
        } else if phrase.eq_ignore_ascii_case(kind) {
            ""
        } else {
            continue;
        };
        let (subject, each) = determiner(subject);
        return (subject, kind, all || each);
    }
    (phrase, "", all)
}

fn japanese(text: &str, label: &str) -> Option<(Unit, Binding)> {
    let each = text
        .strip_prefix("それぞれの")
        .or_else(|| text.strip_prefix('各'));
    let text = each.unwrap_or(text);
    let (tail, by_subject) = match japanese_tail(text, label) {
        Some((tail, by_subject)) => (tail, Some(by_subject)),
        None => (unnamed(text, label)?, None),
    };
    let tail = tail
        .strip_prefix(['は', 'が', 'を', '、'])
        .or_else(|| tail.strip_prefix("って"))
        .unwrap_or(tail)
        .trim();
    let repeated = tail.strip_prefix("それぞれ");
    let binding = match by_subject {
        None => Binding::Possible,
        Some(true) => Binding::Each,
        Some(false) if each.is_some() || repeated.is_some() => Binding::Each,
        Some(false) => Binding::One,
    };
    let tail = repeated.unwrap_or(tail).trim_start();
    if let Some(spec) = tail.strip_prefix('何') {
        let (u, end) = unit::split(spec.trim_start())?;
        return matches!(
            end.trim(),
            "" | "ですか" | "ある" | "ありますか" | "になりますか"
        )
        .then_some((u, binding));
    }
    let (u, end) = unit::split(tail)?;
    let end = end.trim();
    if let Some(tail) = end
        .strip_prefix("に直すと")
        .or_else(|| end.strip_prefix("に換算すると"))
    {
        return matches!(
            tail,
            "いくつ" | "いくつになる" | "いくつですか" | "いくつでしょうか"
        )
        .then_some((u, binding));
    }
    let verb = end
        .strip_suffix("ください")
        .or_else(|| end.strip_suffix("下さい"))
        .or_else(|| end.strip_suffix("もらえる"))
        .or_else(|| end.strip_suffix("もらえますか"))
        .or_else(|| end.strip_suffix("ほしい"))
        .or_else(|| end.strip_suffix("です"))
        .unwrap_or(end);
    matches!(
        verb,
        "で" | "で教えて" | "で表示して" | "で知りたい" | "に換算して" | "に直して"
    )
    .then_some((u, binding))
}

// Only for detecting ambiguity. Keep the grammar for the unit and
// the rest of the request, even when one side omits the subject.
fn unnamed<'a>(text: &'a str, label: &str) -> Option<&'a str> {
    let property = PROPERTIES
        .into_iter()
        .chain(WEIGHT_NAMES)
        .find(|kind| label.ends_with(kind))?;
    let weight = WEIGHT_NAMES.contains(&property);
    let alternatives: &[&str] = if weight {
        &WEIGHT_NAMES
    } else {
        core::slice::from_ref(&property)
    };
    if label != property {
        return alternatives.iter().find_map(|term| text.strip_prefix(term));
    }
    if let Some(tail) = alternatives
        .iter()
        .find_map(|term| splits(text, term).next_back().map(|p| p.1))
    {
        return Some(tail);
    }
    // A request such as 商品は何グラム names the object but omits 重さ.
    if weight {
        return text.rsplit_once(['は', 'が']).map(|p| p.1);
    }
    None
}

fn japanese_tail<'a>(text: &'a str, label: &str) -> Option<(&'a str, bool)> {
    let bare = text.strip_prefix("この").unwrap_or(text);
    if let Some(tail) = text
        .strip_prefix(label)
        .or_else(|| bare.strip_prefix(label))
    {
        return Some((tail, false));
    }
    // A topic pause or a possessive particle may vary before a known property.
    let kind = PROPERTIES
        .into_iter()
        .chain(WEIGHT_NAMES)
        .find(|kind| label.ends_with(kind))?;
    if let Some((topic, rest)) = bare.split_once('、') {
        // Only a packaging qualifier may move before the subject.
        // Swapping two nouns can turn the weight of an item into that of its box.
        if let Some((scope, body)) = label.split_once('の')
            && let Some((subject, property)) = body.split_once('の')
            && !topic.is_empty()
            && topic == subject
            && matches!(scope, "包装込み" | "梱包込み")
        {
            let tail = rest
                .strip_prefix(scope)?
                .strip_prefix('の')?
                .strip_prefix(property)?;
            return Some((tail, false));
        }
        let property = label.strip_prefix(topic)?;
        // A pause can also precede a count such as "1箱の重さ". Never
        // concatenate two subjects ("A、Bの長さ" is not "ABの長さ").
        let property = match property.strip_prefix('の') {
            Some(rest) => rest,
            None => {
                let counter = property.trim_start_matches(|c: char| c.is_ascii_digit());
                if counter == property || !counter.starts_with(|c| matches!(c, '一'..='鿿')) {
                    return None;
                }
                property
            }
        };
        if !topic.is_empty() && property.ends_with(kind) {
            return Some((rest.strip_prefix(property)?, false));
        }
    }
    let subject = label.strip_suffix(kind)?.trim_end_matches('の');
    if subject.is_empty() {
        return None;
    }
    let rest = bare.strip_prefix(subject)?;
    let each = rest
        .strip_prefix("ごと")
        .or_else(|| rest.strip_prefix("それぞれ"));
    let rest = each.unwrap_or(rest);
    let property = rest.strip_prefix('の').unwrap_or(rest);
    let tail = if WEIGHT_NAMES.contains(&kind) {
        // Only weight has a short form here. A bare "何cm" cannot
        // distinguish the length, width and height of the same product.
        if let Some(question) = rest.strip_prefix(['は', 'が'])
            && question
                .strip_prefix("それぞれ")
                .unwrap_or(question)
                .starts_with('何')
        {
            rest
        } else {
            WEIGHT_NAMES
                .into_iter()
                .find_map(|name| property.strip_prefix(name))?
        }
    } else {
        property.strip_prefix(kind)?
    };
    Some((tail, each.is_some()))
}

#[cfg(test)]
mod tests;
