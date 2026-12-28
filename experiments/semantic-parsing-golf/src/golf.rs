//! Standalone quantity parser. Tuples store number, optional unit, and entity byte ranges.
use std::ops::Range;

pub type Binding = (Range<usize>, Option<Range<usize>>, Range<usize>);

pub fn parse(s: &str) -> Vec<Binding> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < s.len() {
        let c = s[i..].chars().next().unwrap();
        if !c.is_ascii_digit() {
            i += c.len_utf8();
            continue;
        }
        let a = i;
        while s.as_bytes().get(i).is_some_and(u8::is_ascii_digit) {
            i += 1;
        }
        let left = s[..a].trim_end();
        let rest = &s[i..];
        if left.ends_with(['#', '＃', ':', '.', '第', '-', '+'])
            || rest.starts_with(|c: char| c.is_ascii_alphabetic())
        {
            continue;
        }
        for (x, unit) in [
            ("frogs", ""),
            ("カエル", "匹"),
            ("鳥", "羽"),
            ("青蛙", "只"),
        ] {
            let p = rest.trim_start();
            if let Some(q) = p.strip_prefix(unit) {
                let q = q.strip_prefix('の').unwrap_or(q);
                if q.strip_prefix(x)
                    .is_some_and(|r| !x.is_ascii() || !r.starts_with(char::is_alphanumeric))
                    && (!unit.is_empty() || rest.len() != p.len())
                    && !left.ends_with(char::is_alphanumeric)
                {
                    let u = s.len() - p.len();
                    let b = s.len() - q.len();
                    out.push((
                        a..i,
                        (!unit.is_empty()).then_some(u..u + unit.len()),
                        b..b + x.len(),
                    ));
                }
            }
            if let Some(l) = if unit.is_empty() {
                left.strip_suffix('×').map(str::trim_end)
            } else if rest.starts_with(unit) {
                Some(left)
            } else {
                None
            } && let Some(before) = l.strip_suffix(x)
                && !before.ends_with(char::is_alphanumeric)
            {
                let u = (!unit.is_empty()).then_some(i..i + unit.len());
                out.push((a..i, u, before.len()..l.len()));
            }
        }
    }
    out
}
