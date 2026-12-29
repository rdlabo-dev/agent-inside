use crate::types::{Graph, Point, Term};
use crate::words::{first, prefix, western};

const RELATIVE: &[Term] = &[
    ("tomorrow", "tomorrow"),
    ("明日", "tomorrow"),
    ("明天", "tomorrow"),
    ("mañana", "tomorrow"),
    ("today", "today"),
    ("今日", "today"),
    ("今天", "today"),
    ("hoy", "today"),
    ("yesterday", "yesterday"),
    ("昨日", "yesterday"),
    ("昨天", "yesterday"),
    ("ayer", "yesterday"),
];

pub fn relative(s: &str, g: &mut Graph) -> Option<usize> {
    let (range, day) = first(s, RELATIVE)?;
    if day == "tomorrow"
        && (s.contains("明後日")
            || s.contains("la mañana")
            || s.contains("pasado mañana")
            || s.contains("大明天"))
    {
        return None;
    }
    Some(g.node("time", range, day, "lexical"))
}

fn digits(s: &str, size: usize) -> Option<u32> {
    let p = s.get(..size)?;
    p.bytes()
        .all(|v| v.is_ascii_digit())
        .then(|| p.parse().ok())
        .flatten()
}

fn calendar(y: u32, m: u32, d: u32) -> bool {
    let leap = y.is_multiple_of(4) && (!y.is_multiple_of(100) || y.is_multiple_of(400));
    let max = match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if leap {
                29
            } else {
                28
            }
        }
        _ => 0,
    };
    y > 0 && d > 0 && d <= max
}

fn part(s: &str, delimiter: char) -> Option<(u32, &str)> {
    let (head, rest) = s.split_once(delimiter)?;
    if !(1..=2).contains(&head.len()) {
        return None;
    }
    Some((digits(head, head.len())?, rest))
}

// Consume the whole calendar expression even if the date does not exist.
// Otherwise the day of month could be misreported as an independent duration.
pub fn date(s: &str, start: usize, g: &mut Graph) -> Option<(usize, Option<Point>)> {
    let raw = &s[start..];
    let y = digits(raw, 4)?;
    let (m, d, end) = match raw.as_bytes().get(4)? {
        b'-' if raw.as_bytes().get(7) == Some(&b'-') => {
            let m = digits(raw.get(5..)?, 2)?;
            let d = digits(raw.get(8..)?, 2)?;
            (m, d, start + 10)
        }
        _ => {
            let suffix = raw[4..].strip_prefix('年')?;
            let (m, rest) = part(suffix, '月')?;
            let (d, rest) = part(rest, '日')?;
            (m, d, s.len() - rest.len())
        }
    };
    let next = &s[end..];
    let value = (calendar(y, m, d) && !next.starts_with(western)).then(|| {
        let id = g.node(
            "time",
            start..end,
            &format!("{y:04}-{m:02}-{d:02}"),
            "syntax",
        );
        Point {
            id,
            start,
            end,
            unit: "date",
        }
    });
    Some((end, value))
}

pub fn clock(s: &str, start: usize, end: usize, g: &mut Graph) -> Option<Point> {
    let digits_text = &s[start..end];
    if digits_text.len() > 2 {
        return None;
    }
    let mut hour: u32 = digits_text.parse().ok()?;
    let mut minute = 0;
    let mut i = end;
    let tail = &s[i..];
    let mut had_clock = false;
    if let Some(rest) = tail.strip_prefix(':') {
        minute = digits(rest, 2)?;
        i += 3;
        had_clock = true;
    } else if tail.starts_with(['時', '点']) && !tail.starts_with("時間") {
        had_clock = true;
        i += 3;
        let after = &s[i..];
        let n = after.bytes().take_while(u8::is_ascii_digit).count();
        if n > 0 {
            if n > 2 || !after[n..].starts_with('分') {
                return None;
            }
            minute = digits(after, n)?;
            i += n + 3;
        } else if after.starts_with('半') {
            minute = 30;
            i += 3
        }
    }
    let before = s[..start].trim_end();
    let rest = s[i..].trim_start();
    let meridian = prefix(rest, &[("pm", "pm"), ("am", "am")]);
    let afternoon = before.ends_with("午後") || before.ends_with("下午");
    let morning = before.ends_with("午前") || before.ends_with("上午");
    if afternoon || morning || meridian.is_some() {
        if hour == 0 || hour > 12 {
            return None;
        }
        hour %= 12;
        if afternoon || meridian.is_some_and(|(_, m)| m == "pm") {
            hour += 12
        }
        if let Some((n, _)) = meridian {
            i = s.len() - rest.len() + n
        }
    } else if !had_clock {
        return None;
    }
    if hour > 23 || minute > 59 || s[i..].starts_with(western) || s[i..].starts_with(':') {
        return None;
    }
    let id = g.node(
        "time",
        start..i,
        &format!("{hour:02}:{minute:02}"),
        "syntax",
    );
    Some(Point {
        id,
        start,
        end: i,
        unit: "clock",
    })
}
