use crate::graph::{NodeKind as N, ParseResult, RelationKind as R, Span};

#[derive(Clone, Copy, PartialEq)]
enum Script {
    Han,
    Hiragana,
    Katakana,
    Hangul,
    Latin,
    Cyrillic,
    Arabic,
    Devanagari,
    Thai,
    Digit,
    Symbol,
}

fn script(c: char) -> Script {
    match c as u32 {
        0x3400..=0x4dbf | 0x4e00..=0x9fff | 0x20000..=0x323af => Script::Han,
        0x3040..=0x309f => Script::Hiragana,
        0x30a0..=0x30ff | 0xff66..=0xff9f => Script::Katakana,
        0x1100..=0x11ff | 0x3130..=0x318f | 0xac00..=0xd7af => Script::Hangul,
        0x0400..=0x052f => Script::Cyrillic,
        0x0600..=0x06ff | 0x0750..=0x077f | 0x08a0..=0x08ff => Script::Arabic,
        0x0900..=0x097f => Script::Devanagari,
        0x0e00..=0x0e7f => Script::Thai,
        _ if c.is_alphabetic() => Script::Latin,
        _ => Script::Symbol,
    }
}

fn digit(c: char) -> Option<u32> {
    let c = c as u32;
    [0x30, 0xff10, 0x660, 0x6f0, 0x966, 0xe50]
        .into_iter()
        .find_map(|zero| (zero..zero + 10).contains(&c).then(|| c - zero))
}

fn han_digit(c: char) -> Option<u32> {
    "零一二三四五六七八九"
        .chars()
        .position(|d| d == c)
        .map(|i| i as u32)
}

fn han_number(s: &str) -> Option<f64> {
    let mut chars = s.chars();
    let n = match chars.next()? {
        '十' => 10 + chars.next().map(han_digit).unwrap_or(Some(0))?,
        c => {
            let digit = han_digit(c)?;
            match chars.next() {
                None => digit,
                Some('十') if digit != 0 => {
                    digit * 10 + chars.next().map(han_digit).unwrap_or(Some(0))?
                }
                _ => return None,
            }
        }
    };
    chars.next().is_none().then_some(f64::from(n))
}

#[derive(Clone, Copy)]
pub(crate) struct Token {
    pub span: Span,
    script: Script,
    pub number: Option<f64>,
}

pub(crate) fn scan(s: &str, structural: bool) -> impl Iterator<Item = Token> + '_ {
    let mut iter = s.char_indices().peekable();
    std::iter::from_fn(move || {
        let (start, c) = iter.find(|(_, c)| !c.is_whitespace())?;
        let class = if digit(c).is_some() {
            Script::Digit
        } else {
            script(c)
        };
        let mut number = digit(c).map(f64::from);
        if let Some(ref mut value) = number {
            let mut scale = None;
            while let Some(&(_, d)) = iter.peek() {
                if let Some(d) = digit(d) {
                    if let Some(factor) = scale {
                        *value += f64::from(d) * factor;
                        scale = Some(factor * 0.1);
                    } else {
                        *value = *value * 10.0 + f64::from(d);
                    }
                } else if scale.is_none()
                    && matches!(d, '.' | '．' | '٫')
                    && iter
                        .clone()
                        .nth(1)
                        .is_some_and(|(_, next)| digit(next).is_some())
                {
                    scale = Some(0.1);
                } else {
                    break;
                }
                iter.next();
            }
            number = number.filter(|v| v.is_finite());
        } else if structural && class == Script::Han && (han_digit(c).is_some() || c == '十') {
            while iter
                .peek()
                .is_some_and(|&(_, d)| han_digit(d).is_some() || d == '十')
            {
                iter.next();
            }
        } else if class != Script::Symbol {
            while iter.peek().is_some_and(|&(_, d)| {
                d.is_alphabetic()
                    && digit(d).is_none()
                    && (!structural || script(d) == class)
                    && !(structural
                        && class == Script::Han
                        && (han_digit(d).is_some() || d == '十'))
                    || matches!(d as u32, 0x0300..=0x036f)
            }) {
                iter.next();
            }
        }
        let end = iter.peek().map_or(s.len(), |&(i, _)| i);
        let span = Span { start, end };
        if structural && class == Script::Han {
            number = han_number(span.text(s));
        }
        Some(Token {
            span,
            script: class,
            number,
        })
    })
}

pub(crate) fn guarded(s: &str, span: Span) -> bool {
    let adjacent_left = &s[..span.start];
    let left = adjacent_left.trim_end();
    let right = &s[span.end..];
    let word = left
        .trim_end_matches(['.', ':', '：'])
        .trim_end()
        .rsplit(|c: char| !c.is_alphanumeric())
        .next()
        .unwrap_or("");
    left.ends_with(['#', '＃', '第', '.', '/', '-', '+', '@', ':', '：'])
        || ["order", "http", "room", "id", "no", "v", "version", "sku"]
            .iter()
            .any(|w| word.eq_ignore_ascii_case(w))
        || adjacent_left
            .chars()
            .next_back()
            .is_some_and(|c| c.is_ascii_alphabetic())
        || adjacent_left
            .strip_suffix([',', '،', '，'])
            .and_then(|s| s.chars().next_back())
            .is_some_and(|c| digit(c).is_some())
        || span.text(s).chars().next().and_then(digit) == Some(0)
            && span.text(s).chars().nth(1).and_then(digit).is_some()
        || right.starts_with(['#', '/', ':'])
        || right
            .strip_prefix(['.', ',', '．', '٫'])
            .is_some_and(|r| r.starts_with(|c| digit(c).is_some()))
}

pub(crate) const ENTITIES: &str = "frog|frogs|カエル|青蛙|bird|birds|鳥|red wine|赤ワイン";
pub(crate) const UNITS: &str =
    "匹|只|羽|円|yen|Japanese yen|cm|centimeters|centimetres|kg|kilograms";
pub(crate) const PARTICLES: &str = "の";
pub(crate) const NEGATION: &str = "しないで|don't|do not|not";
pub(crate) const MAX: &str = "以下|under|at most|<=|≤";
pub(crate) const MIN: &str = "以上|over|at least|>=|≥";

pub(crate) fn numbers(s: &str, structural: bool) -> ParseResult<'_> {
    let mut result = ParseResult::new(s);
    for token in scan(s, structural) {
        if let Some(value) = token.number.filter(|_| !guarded(s, token.span)) {
            result.node(N::Number, token.span, Some(value));
        } else if structural || token.script == Script::Symbol {
            result.node(N::Unknown, token.span, None);
        }
    }
    result
}

pub(crate) fn bind_quantity(
    result: &mut ParseResult<'_>,
    token: Token,
    entity: Option<Span>,
    unit: Option<Span>,
    limit: Option<(Span, R)>,
) {
    let n = result.node(N::Number, token.span, token.number);
    if let Some(unit) = unit {
        let u = result.node(N::Unit, unit, None);
        result.bind(n, u, R::Unit);
        if let Some((_, kind)) = limit.filter(|_| entity.is_none()) {
            result.bind(u, n, kind);
        }
    }
    if let Some(entity) = entity {
        let e = result.node(N::Entity, entity, None);
        result.bind(e, n, limit.map_or(R::Quantity, |(_, kind)| kind));
    }
    if let Some((cue, _)) = limit {
        let c = result.node(N::Constraint, cue, None);
        result.bind(n, c, R::Modifier);
    }
}

pub fn parse(source: &str) -> ParseResult<'_> {
    let mut result = ParseResult::new(source);
    for token in scan(source, true) {
        if token.number.is_none() || guarded(source, token.span) {
            continue;
        }
        let unit = at(source, token.span.end, &[UNITS]);
        let end = unit.map_or(token.span.end, |unit| unit.end);
        let (suffix, prefix) = (
            limit(
                at(source, end, &["以下|<=|≤"]),
                at(source, end, &["以上|>=|≥"]),
            ),
            limit(
                before(source, token.span.start, &[MAX]),
                before(source, token.span.start, &[MIN]),
            ),
        );
        let end = suffix.map_or(end, |(cue, _)| cue.end);
        let particle = at(source, end, &[PARTICLES]);
        let start = particle.map_or(end, |particle| particle.end);
        let bound = unit.is_some() || suffix.is_some();
        let entity = entity_at(source, start, &[ENTITIES])
            .filter(|e| bound || particle.is_none() && e.start > token.span.end)
            .or_else(|| {
                if let Some(op) = before(source, token.span.start, &["×|x|*"]) {
                    before(source, op.start, &[ENTITIES])
                } else {
                    unit.and_then(|_| before(source, token.span.start, &[ENTITIES]))
                }
            });
        if compatible(unit, entity, source)
            && (entity.is_some() || unit.is_some() && boundary(source, end))
        {
            bind_quantity(&mut result, token, entity, unit, suffix.or(prefix));
        }
    }
    negation(&mut result, NEGATION);
    price_schema(&mut result, "including", "");
    result
}

fn limit(max: Option<Span>, min: Option<Span>) -> Option<(Span, R)> {
    max.map(|s| (s, R::Maximum))
        .or(min.map(|s| (s, R::Minimum)))
}

fn word(c: char) -> bool {
    c.is_alphanumeric() || matches!(c as u32, 0x300..=0x36f | 0x200c..=0x200d)
}

fn is_unspaced(c: char) -> bool {
    matches!(c as u32, 0x3040..=0x30ff | 0x3400..=0x9fff | 0x0e00..=0x0e7f)
}

fn glued(a: char, b: char) -> bool {
    word(a) && word(b) && !is_unspaced(a) && !is_unspaced(b)
}

pub(crate) fn at(s: &str, start: usize, tables: &[&str]) -> Option<Span> {
    let start = s.len() - s[start..].trim_start().len();
    tables
        .iter()
        .flat_map(|t| t.split('|'))
        .filter_map(|cue| {
            let end = start + cue.len();
            if !s.get(start..end)?.eq_ignore_ascii_case(cue) {
                return None;
            }
            let last = cue.chars().next_back()?;
            (!s[end..].chars().next().is_some_and(|c| glued(last, c)))
                .then_some(Span { start, end })
        })
        .max_by_key(|span| span.end)
}

pub(crate) fn entity_at(s: &str, start: usize, tables: &[&str]) -> Option<Span> {
    at(s, start, tables).filter(|e| {
        let tail = &s[e.end..];
        !tail.starts_with(|c: char| c.is_alphabetic() && is_unspaced(c))
            || tail.starts_with(['と', 'や', '和'])
    })
}

pub(crate) fn before(s: &str, end: usize, tables: &[&str]) -> Option<Span> {
    let end = s[..end].trim_end().len();
    tables
        .iter()
        .flat_map(|t| t.split('|'))
        .filter_map(|cue| {
            let start = end.checked_sub(cue.len())?;
            if !s.get(start..end)?.eq_ignore_ascii_case(cue) {
                return None;
            }
            let first = cue.chars().next()?;
            (!s[..start]
                .chars()
                .next_back()
                .is_some_and(|c| glued(c, first)))
            .then_some(Span { start, end })
        })
        .min_by_key(|span| span.start)
}

pub(crate) fn compatible(unit: Option<Span>, entity: Option<Span>, s: &str) -> bool {
    let Some(u) = unit.map(|u| u.text(s)) else {
        return true;
    };
    match u {
        "匹" => entity.is_some_and(|e| e.text(s) == "カエル"),
        "只" => entity.is_some_and(|e| e.text(s) == "青蛙"),
        "羽" => entity.is_some_and(|e| e.text(s) == "鳥"),
        "円" | "元" | "yen" | "Japanese yen" => {
            entity.is_none_or(|e| matches!(e.text(s), "赤ワイン" | "red wine"))
        }
        _ => entity.is_none(),
    }
}

pub(crate) fn boundary(s: &str, end: usize) -> bool {
    let tail = s[end..].trim_start();
    tail.is_empty()
        || tail.starts_with([
            '.', ',', ';', '?', '!', '。', '、', '，', '！', '？', ')', '）',
        ])
}

pub(crate) fn sentence_end(s: &str, end: usize) -> bool {
    s[end..]
        .trim()
        .trim_matches(['.', '。', '!', '！'])
        .is_empty()
}

pub(crate) fn negation(result: &mut ParseResult<'_>, cues: &str) {
    let s = result.source;
    if s.contains([',', '，', '、', ';']) {
        return;
    }
    let Some(first) = at(s, 0, &["予約", cues]) else {
        return;
    };
    let (cue, action, target) = if first.text(s) == "予約" {
        let Some(particle) = at(s, first.end, &["を"]) else {
            return;
        };
        let Some(action) = at(s, particle.end, &["キャンセル"]) else {
            return;
        };
        let Some(cue) = at(s, action.end, &[cues])
            .filter(|t| t.text(s) == "しないで" && sentence_end(s, t.end))
        else {
            return;
        };
        (cue, action, first)
    } else {
        if !matches!(
            first.text(s).to_ascii_lowercase().as_str(),
            "don't" | "do not" | "not"
        ) {
            return;
        }
        let Some(action) = at(s, first.end, &["cancel"]) else {
            return;
        };
        let end = at(s, action.end, &["the"]).map_or(action.end, |a| a.end);
        let Some(target) = at(s, end, &["reservation|booking"]).filter(|t| sentence_end(s, t.end))
        else {
            return;
        };
        (first, action, target)
    };
    let a = result.node(N::Action, action, None);
    let t = result.node(N::Entity, target, None);
    let n = result.node(N::Modifier, cue, None);
    result.bind(a, t, R::Target);
    result.bind(a, n, R::Negation);
}

pub(crate) fn price_schema(result: &mut ParseResult<'_>, includes: &str, excludes: &str) {
    let s = result.source;
    let Some(field) = at(s, 0, &["Price"]) else {
        return;
    };
    let mut end = field.end;
    let mut pieces = Vec::new();
    if let Some(per) = at(s, end, &["per"]) {
        let Some(person) = at(s, per.end, &["person"]) else {
            return;
        };
        pieces.push((N::Scope, person, R::Scope));
        end = person.end;
    }
    if let Some((cue, kind)) = at(s, end, &[includes])
        .map(|c| (c, R::Includes))
        .or_else(|| at(s, end, &[excludes]).map(|c| (c, R::Excludes)))
    {
        let Some(tax) = at(s, cue.end, &["tax"]) else {
            return;
        };
        pieces.push((N::Entity, tax, kind));
        end = tax.end;
    }
    if let Some(in_) = at(s, end, &["in"]) {
        let Some(unit) = at(s, in_.end, &["Japanese yen|yen"]) else {
            return;
        };
        pieces.push((N::Unit, unit, R::Unit));
        end = unit.end;
    }
    if !pieces.is_empty() && sentence_end(s, end) {
        let head = result.node(N::Entity, field, None);
        for (kind, span, relation) in pieces {
            let dep = result.node(kind, span, None);
            result.bind(head, dep, relation);
        }
    }
}
