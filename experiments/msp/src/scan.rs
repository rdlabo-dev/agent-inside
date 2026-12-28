use crate::{Graph, Kind, Mode, digits::ZEROS};

fn digit(c: char) -> Option<u8> {
    if c.is_ascii() {
        return c.is_ascii_digit().then(|| c as u8 - b'0');
    }
    let code = c as u32;
    let start = ZEROS.partition_point(|&base| base <= code);
    let delta = code - ZEROS[start - 1];
    (delta < 10).then_some(delta as u8)
}

pub fn horizontal(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\u{a0}' | '\u{202f}' | '\u{3000}')
}

pub fn currency(c: char) -> bool {
    matches!(
        c,
        '¥' | '￥' | '$' | '＄' | '€' | '£' | '₩' | '₹' | '฿' | '₪' | '₺' | '৳'
    )
}

fn quote(c: char) -> Option<char> {
    match c {
        '「' => Some('」'),
        '『' => Some('』'),
        '“' => Some('”'),
        '«' => Some('»'),
        '"' => Some('"'),
        _ => None,
    }
}

fn uuid(s: &str) -> bool {
    let Some(id) = s.get(..36) else { return false };
    !s[36..].starts_with(|c: char| c.is_ascii_alphanumeric())
        && id.bytes().enumerate().all(|(i, b)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
}

fn valid_date(s: &str) -> bool {
    if s.len() != 10 || s.as_bytes()[4] != b'-' || s.as_bytes()[7] != b'-' {
        return false;
    }
    let (Ok(year), Ok(month), Ok(day)) = (
        s[..4].parse::<u16>(),
        s[5..7].parse::<u8>(),
        s[8..].parse::<u8>(),
    ) else {
        return false;
    };
    let days = match month {
        2 if year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        _ => return false,
    };
    (1..=days).contains(&day)
}

fn valid_time(s: &str) -> bool {
    let Some((h, m)) = s.split_once(':') else {
        return false;
    };
    h.len() <= 2
        && m.len() == 2
        && h.parse::<u8>().is_ok_and(|x| x < 24)
        && m.parse::<u8>().is_ok_and(|x| x < 60)
}

fn grouped(s: &str, separator: char) -> bool {
    let mut groups = s.split(separator);
    let first = groups.next().unwrap();
    (1..=3).contains(&first.len())
        && groups.all(|g| g.len() == 3 && g.bytes().all(|x| x.is_ascii_digit()))
        && first.bytes().all(|x| x.is_ascii_digit())
}

// Scan the entire numeric expression. Never promote the tail of a date,
// fraction, version or ambiguous grouping to a stand-alone count.
fn numeric(s: &str, has_currency: bool) -> (usize, Option<(Kind, Option<String>)>) {
    let mut ascii = String::new();
    let mut chars = s.char_indices().peekable();
    let mut end = 0;
    let mut block = None;
    let mut mixed = false;
    while let Some((i, c)) = chars.next() {
        if let Some(d) = digit(c) {
            let base = c as u32 - d as u32;
            mixed |= block.is_some_and(|b| b != base);
            block = Some(base);
            ascii.push((b'0' + d) as char);
        } else if chars.peek().is_some_and(|(_, c)| digit(*c).is_some()) {
            ascii.push(match c {
                '：' | ':' => ':',
                '-' | '−' => '-',
                '/' | '／' => '/',
                ',' | '，' => ',',
                '.' | '．' => '.',
                '٫' => 'd',
                '٬' => 'g',
                _ => break,
            });
        } else {
            break;
        }
        end = i + c.len_utf8();
    }
    let result = if mixed || ascii.contains('/') {
        None
    } else if ascii.contains('-') {
        valid_date(&ascii).then_some((Kind::Date, None))
    } else if ascii.contains(':') {
        valid_time(&ascii).then_some((Kind::Time, None))
    } else {
        let value = normalize(ascii, has_currency);
        Some((Kind::Number, value))
    };
    (end, result)
}

fn normalize(raw: String, has_currency: bool) -> Option<String> {
    let integer = if let Some((integer, fraction)) = raw.split_once(['.', 'd']) {
        if !fraction.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        // A single separator before three places may be grouping or a radix.
        if raw.contains('.') && fraction.len() == 3 && integer.len() <= 3 && integer != "0" {
            return None;
        }
        integer
    } else {
        &raw
    };
    if integer.contains(',') && (!has_currency || !grouped(integer, ',')) {
        return None;
    }
    if integer.contains('g') && !grouped(integer, 'g') {
        return None;
    }
    if !raw.contains([',', 'g', 'd']) {
        return Some(raw);
    }
    Some(raw.replace([',', 'g'], "").replace('d', "."))
}

fn cue(s: &str, before: &str) -> Option<usize> {
    // These are source cues only. Never guess the clause or action they govern.
    if let Some(word) = ["しない", "場合", "もし", "如果", "不要", "ไม่"]
        .iter()
        .find(|word| s.starts_with(**word))
    {
        return Some(word.len());
    }
    if before.ends_with(char::is_alphanumeric) {
        return None;
    }
    for word in ["if", "not", "except"] {
        if s.get(..word.len())
            .is_some_and(|w| w.eq_ignore_ascii_case(word))
            && !s[word.len()..].starts_with(char::is_alphanumeric)
        {
            return Some(word.len());
        }
    }
    None
}

// A letter immediately before digits often indicates an alphanumeric code.
// Adjacent script/number boundaries are customary in these writing systems.
fn in_word(c: char) -> bool {
    c == '_'
        || (c.is_alphanumeric()
            && !matches!(c,
        'ก'..='๛'|'ぁ'..='ヿ'|'㐀'..='鿿'|'가'..='힣'|'𠀀'..='𯨟'))
}

fn spaced_group(before: &str, current: &str, after: &str) -> bool {
    fn triple(s: &str) -> bool {
        s.chars()
            .take(4)
            .take_while(|c| digit(*c).is_some())
            .count()
            == 3
    }
    (before.ends_with(horizontal)
        && before
            .trim_end_matches(horizontal)
            .ends_with(|c| digit(c).is_some())
        && triple(current))
        || (after.starts_with(horizontal) && triple(after.trim_start_matches(horizontal)))
}

pub fn scan(text: &str, mode: Mode, graph: &mut Graph) {
    let mut pos = 0;
    while pos < text.len() {
        let s = &text[pos..];
        let c = s.chars().next().unwrap();
        let len = c.len_utf8();
        let before = &text[..pos];

        if mode == Mode::Numbers {
            if digit(c).is_some() {
                let end = pos + s.len() - s.trim_start_matches(|x| digit(x).is_some()).len();
                let value = text[pos..end]
                    .chars()
                    .map(|x| char::from(b'0' + digit(x).unwrap()))
                    .collect();
                graph.source(pos..end, Kind::Number, Some(value));
                pos = end;
            } else {
                pos += len;
            }
            continue;
        }
        if let Some(close) = quote(c) {
            let Some(i) = s[len..].find(close) else { break };
            let end = pos + len + i + close.len_utf8();
            graph.source(pos..end, Kind::Quoted, None);
            pos = end;
            continue;
        }
        if c.is_ascii_hexdigit() && !before.ends_with(in_word) && uuid(s) {
            graph.source(pos..pos + 36, Kind::Reference, None);
            pos += 36;
            continue;
        }
        if matches!(c, '#' | '＃') && s[len..].starts_with(|x| digit(x).is_some()) {
            let end = text.len()
                - s[len..]
                    .trim_start_matches(|x: char| {
                        digit(x).is_some() || x.is_ascii_alphabetic() || x == '-'
                    })
                    .len();
            graph.source(pos..end, Kind::Reference, None);
            pos = end;
            continue;
        }
        let sign = matches!(c, '-' | '−' | '+') && s[len..].starts_with(|x| digit(x).is_some());
        if sign || digit(c).is_some() {
            let body = if sign { &s[len..] } else { s };
            let cash = before.trim_end_matches(horizontal).ends_with(currency);
            let (n, parsed) = numeric(body, cash);
            let end = pos + n + if sign { len } else { 0 };
            // ASCII codes such as A17, exponents, and leading fractions lack a quantity boundary.
            if !before.ends_with(in_word)
                && !spaced_group(before, body, &text[end..])
                && !before.ends_with(['.', ',', '/', '٫'])
                && let Some((kind, mut value)) = parsed
            {
                if sign
                    && c != '+'
                    && let Some(v) = &mut value
                {
                    v.insert(0, '-');
                }
                graph.source(pos..end, kind, value);
            }
            pos = end;
            continue;
        }
        if let Some(n) = cue(s, before) {
            graph.source(pos..pos + n, Kind::Cue, None);
            pos += n;
            continue;
        }
        pos += len;
    }
}
