use crate::lexicon::{COUNT, LOWER, MEASURES, UNITS, UPPER};
use crate::scan::{currency, horizontal};
use crate::types::{Graph, Kind, Relation, Span};

fn boundary(s: &str) -> bool {
    !s.starts_with(|c: char| {
        c.is_alphanumeric() || c == '/' || c == '_' || matches!(c, '\u{300}'..='\u{36f}')
    })
}

fn unit_end(s: &str) -> bool {
    boundary(s)
        || s.starts_with(['を', 'に', 'の', 'が', 'で', 'と', 'は', 'も'])
        || s.starts_with("以上")
        || s.starts_with("以下")
}

fn matches_end(s: &str, marker: &str) -> bool {
    let Some(start) = s.len().checked_sub(marker.len()) else {
        return false;
    };
    s.get(start..)
        .is_some_and(|t| t.eq_ignore_ascii_case(marker))
        && (!marker.starts_with(|c: char| c.is_ascii_alphabetic())
            || !s[..start].ends_with(char::is_alphanumeric))
}

fn comparison(before: &str, after: &str, end: usize) -> Option<(Relation, Span)> {
    let left = before.trim_end_matches(horizontal);
    let right = after.trim_start_matches(horizontal);
    let pos = end + after.len() - right.len();
    for (rel, markers, post) in [
        (Relation::Minimum, LOWER, ["以上", "이상", "على الأقل"]),
        (Relation::Maximum, UPPER, ["以下", "이하", "على الأكثر"]),
    ] {
        if let Some(m) = markers.iter().find(|m| matches_end(left, m)) {
            return Some((rel, left.len() - m.len()..left.len()));
        }
        if let Some(m) = post.iter().find(|m| right.starts_with(**m)) {
            return Some((rel, pos..pos + m.len()));
        }
    }
    None
}

fn ideograph(c: char) -> bool {
    matches!(c,'\u{3400}'..='\u{4dbf}'|'\u{4e00}'..='\u{9fff}'|'々'|'\u{20000}'..='\u{2fa1f}')
}

fn kana(c: char) -> bool {
    matches!(c, 'ァ'..='ヺ' | 'ー')
}

fn nominal(s: &str) -> Option<usize> {
    let word = s
        .split(|c: char| {
            horizontal(c)
                || matches!(
                    c,
                    '.' | ',' | '!' | '?' | ';' | ':' | ')' | '،' | '।' | '\n' | '。' | '、'
                )
        })
        .next()?;
    if word.is_empty() || word.len() > 48 {
        return None;
    }
    COUNT
        .iter()
        .any(|w| word.eq_ignore_ascii_case(w))
        .then_some(word.len())
}

fn east_asian_head(s: &str, japanese: bool) -> Option<usize> {
    let len = s.len()
        - s.trim_start_matches(|c| ideograph(c) || (japanese && kana(c)))
            .len();
    if len == 0 || len > 30 {
        return None;
    }
    let tail = &s[len..];
    if !boundary(tail)
        && !(japanese && tail.starts_with(['を', 'に', 'が', 'と', 'は', 'で', 'も', 'の']))
    {
        return None;
    }
    if japanese {
        return Some(len);
    }
    // Adjacent Chinese clauses have no reliable right boundary. Only bind
    // a known head after a classifier, not the entire remaining Han run.
    [
        "青蛙", "鸟", "人", "票", "房间", "苹果", "书", "猫", "狗", "瓶子", "座位", "客人",
    ]
    .contains(&&s[..len])
    .then_some(len)
}

fn previous_head(before: &str) -> Option<Span> {
    if !before.ends_with(horizontal) {
        return None;
    }
    let left = before.trim_end_matches(horizontal);
    let word = left.rsplit(char::is_whitespace).next()?;
    [
        "개구리",
        "좌석",
        "표",
        "사과",
        "새",
        "방",
        "กบ",
        "ตั๋ว",
        "นก",
        "ห้อง",
    ]
    .contains(&word)
    .then_some(left.len() - word.len()..left.len())
}

fn unit_and_head(text: &str, span: &Span) -> (Option<Span>, Option<Span>) {
    let before = text[..span.start].trim_end_matches(horizontal);
    if let Some(ch) = before.chars().next_back().filter(|c| currency(*c)) {
        return (Some(before.len() - ch.len_utf8()..before.len()), None);
    }
    let rest = text[span.end..].trim_start_matches(horizontal);
    let pos = text.len() - rest.len();
    if rest.is_empty() {
        return (None, None);
    }
    if let Some(u) = UNITS
        .iter()
        .chain(MEASURES)
        .filter(|u| rest.strip_prefix(**u).is_some_and(unit_end))
        .max_by_key(|u| u.len())
    {
        let end = pos + u.len();
        if !MEASURES.contains(u) {
            return (Some(pos..end), None);
        }
        let head = text[end..].strip_prefix(" of ").and_then(|s| {
            let n = s.len() - s.trim_start_matches(char::is_alphabetic).len();
            (n > 0
                && n <= 48
                && (s[n..].is_empty() || s[n..].starts_with([',', '.', ';', '!', '?'])))
            .then_some(end + 4..end + 4 + n)
        });
        return (Some(pos..end), head);
    }
    if let Some(u) = ["마리", "개", "장", "ตัว", "ใบ", "คัน"]
        .iter()
        .find(|u| rest.starts_with(**u))
    {
        return (Some(pos..pos + u.len()), previous_head(&text[..span.start]));
    }
    if let Some(u) = ["টি", "জন", "con ", "chiếc ", "quả "]
        .iter()
        .find(|u| rest.starts_with(**u))
    {
        let s = rest[u.len()..].trim_start_matches(horizontal);
        let start = text.len() - s.len();
        let head = nominal(s).map(|n| start..start + n);
        if head.is_some() || !u.ends_with(' ') {
            return (Some(pos..pos + u.trim_end().len()), head);
        }
    }
    let first = rest.chars().next().unwrap();
    if "匹羽つ個本名人枚泊台冊杯席件組只个张把条位瓶间头".contains(first) {
        let end = pos + first.len_utf8();
        let tail = &text[end..];
        if tail.starts_with('目') {
            return (None, None);
        }
        if let Some(s) = tail.strip_prefix('の') {
            let start = text.len() - s.len();
            return (
                Some(pos..end),
                east_asian_head(s, true).map(|n| start..start + n),
            );
        }
        let head = east_asian_head(tail, false).map(|n| end..end + n);
        if head.is_none() && "只个张把条位瓶间头".contains(first) && tail.starts_with(ideograph)
        {
            return (None, None);
        }
        return (Some(pos..end), head);
    }
    if pos > span.end {
        return (None, nominal(rest).map(|len| pos..pos + len));
    }
    (None, None)
}

fn is_range(text: &str, left: &Span, right: &Span) -> bool {
    let separators = ['〜', '～', '–'];
    let middle = text[left.end..right.start].trim_matches(horizontal);
    middle.starts_with(separators)
        && middle.chars().count() == 1
        && !text[..left.start]
            .trim_end_matches(horizontal)
            .ends_with(separators)
        && !text[right.end..]
            .trim_start_matches(horizontal)
            .starts_with(separators)
}

pub fn bind(text: &str, graph: &mut Graph, edges: bool) {
    // Only the original scan may start a chunk. Added nodes cannot seed another one.
    for id in 0..graph.nodes.len() {
        let node = &graph.nodes[id];
        if node.value.is_none() {
            continue;
        }
        let span = node.span.clone();
        if edges && id > 0 {
            let previous = &graph.nodes[id - 1];
            if previous.value.is_some() && is_range(text, &previous.span, &span) {
                graph.link(id - 1, id, Relation::Range);
            }
        }
        let mut detail = |span, kind, relation| {
            let to = graph.source(span, kind, None);
            if edges {
                graph.link(id, to, relation);
            }
        };
        let (unit, head) = unit_and_head(text, &span);
        let mut chunk = span;
        if let Some(unit) = unit {
            chunk.start = chunk.start.min(unit.start);
            chunk.end = chunk.end.max(unit.end);
            detail(unit, Kind::Unit, Relation::Unit);
        }
        if let Some(head) = head {
            detail(head, Kind::Entity, Relation::Quantity);
        }
        if let Some((relation, marker)) =
            comparison(&text[..chunk.start], &text[chunk.end..], chunk.end)
        {
            detail(marker, Kind::Comparison, relation);
        }
    }
}
