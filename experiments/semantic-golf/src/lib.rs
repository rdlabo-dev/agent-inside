#![no_std]
mod binding;
mod confidence;
pub mod golf;
mod types;
pub use types::*;

// Sequence of independent ablations. 0 is digits only; 16 is the conservative parser.
pub fn parse(s: &str, stage: u8, out: &mut Emit<'_>) {
    if stage == 1 {
        golf::scan(s, out);
        return;
    }
    let mut start = None;
    for (i, c) in s.char_indices().chain([(s.len(), ' ')]) {
        if c.is_ascii_digit()
            || (stage >= 2 && matches!(c,'０'..='９'|'٠'..='٩'|'۰'..='۹'|'०'..='९'|'๐'..='๙'))
        {
            start.get_or_insert(i);
        } else if let Some(a) = start.take() {
            let left = &s[..a];
            if stage >= 4
                && (left.ends_with(['#', '_']) || left.ends_with(|x: char| x.is_ascii_alphabetic()))
            {
                continue;
            }
            if stage >= 15
                && (left.ends_with(['€', '¥'])
                    || (stage < 21 && left.ends_with('£'))
                    || (stage < 19 && left.ends_with('$'))
                    || coordinated(left))
            {
                continue;
            }
            if stage >= 12 && fragment(left) {
                continue;
            }
            out("number", a, i, a, i);
            if stage < 2 {
                continue;
            }
            let r = s[i..].trim_start();
            let b = s.len() - r.len();
            let word = r.split(|x: char| !x.is_alphabetic()).next().unwrap_or("");
            let w = word.len();
            let unit = if stage >= 3 {
                prefix(r,"kg cm km mm ml mg GB MB Hz USD EUR JPY % °C 円 人 匹 羽 頭 枚 冊 只 件 个 本 名 位 歳 時 年 月 日 分 回")
            } else {
                None
            };
            if stage >= 21 {
                confidence::bind(s, a, i, stage, out)
            } else if stage >= 17 {
                binding::bind(s, a, i, stage, out)
            }
            if let Some(u) = unit {
                let j = b + u.len();
                out("unit", b, j, a, i);
                if stage >= 5
                    && matches!(
                        u,
                        "匹" | "羽"
                            | "頭"
                            | "枚"
                            | "冊"
                            | "只"
                            | "件"
                            | "个"
                            | "本"
                            | "人"
                            | "名"
                            | "位"
                    )
                {
                    let k = if s[j..].starts_with('の') { j + 3 } else { j };
                    if (stage < 17 || matches!(u, "匹" | "羽" | "只" | "个" | "頭"))
                        && (stage < 15 || u != "位")
                        && (k > j || matches!(u, "只" | "个" | "位"))
                    {
                        let tail = s[k..]
                            .split(|x: char| !x.is_alphabetic() || "をはがのにとで、".contains(x))
                            .next()
                            .unwrap_or("");
                        if !tail.is_empty()
                            && tail.chars().count() <= 10
                            && (stage < 21 || confidence::classifier(stage, tail, k > j))
                        {
                            out("quantity", a, i, k, k + tail.len())
                        }
                    }
                }
            } else if stage < 17 && b > i && w > 0 {
                let plural = word.ends_with('s')
                    && w >= 4
                    && !matches!(word, "plus" | "this" | "then" | "versus" | "was" | "has");
                let ok = match stage {
                    2..=5 => true,
                    6 => w >= 4,
                    7 => plural || word.ends_with("en"),
                    8 => plural,
                    9 => plural && word.is_ascii(),
                    10 => plural && word.starts_with(|x: char| x.is_lowercase()),
                    11 => {
                        plural
                            && word.starts_with(|x: char| x.is_lowercase())
                            && s[b + w..]
                                .trim_start()
                                .starts_with(|x: char| !x.is_alphabetic())
                            || (plural && s[b + w..].trim().is_empty())
                    }
                    12 => plural,
                    13 => plural && !scale(word),
                    _ => {
                        plural
                            && !scale(word)
                            && word.starts_with(|x: char| x.is_lowercase())
                            && word.len() >= 5
                            && s[a..i].chars().count() <= 3
                    }
                };
                if ok
                    && (stage < 16
                        || (!s[b + w..].starts_with('-')
                            && word.is_ascii()
                            && !s[b + w..]
                                .trim_start()
                                .starts_with(|x: char| x.is_alphabetic())))
                {
                    out("quantity", a, i, b, b + w)
                }
            }
            if stage >= 5 {
                let end = unit.map_or(i, |u| b + u.len());
                for (kind, l, h) in [
                    ("min", "≥ >= at_least", "以上"),
                    ("max", "≤ <= at_most", "以下"),
                    ("lt", "<", "未満"),
                    ("gt", ">", "超"),
                ] {
                    let before = left.trim_end();
                    for marker in l.split(' ') {
                        let m = match marker {
                            "at_least" => "at least",
                            "at_most" => "at most",
                            _ => marker,
                        };
                        if let Some(pre) = before.strip_suffix(m) {
                            if !pre.ends_with(|x: char| x.is_alphabetic()) || !m.starts_with("at") {
                                out(kind, pre.len(), before.len(), a, i)
                            }
                        }
                    }
                    if s[end..].starts_with(h) {
                        out(kind, end, end + h.len(), a, i)
                    }
                }
                if let Some(label) = left.trim_end().strip_suffix([':', '：', '=', '×']) {
                    let label = label.trim_end();
                    let p = label
                        .rsplit(|x: char| !x.is_alphabetic())
                        .next()
                        .unwrap_or("");
                    if !p.is_empty() {
                        out("value", a, i, label.len() - p.len(), label.len())
                    }
                }
            }
        }
    }
    if stage >= 5 {
        if stage >= 12 {
            if let Some(i) = s.find(" in ") {
                let head = &s[..i];
                let unit = s[i + 4..]
                    .split(|x: char| !x.is_alphabetic())
                    .next()
                    .unwrap_or("");
                let root = head.split(" of ").next().unwrap_or("");
                let key = root
                    .rsplit(|x: char| !x.is_alphabetic())
                    .next()
                    .unwrap_or("");
                if !head.ends_with(" of ")
                    && !key.is_empty()
                    && matches!(
                        unit,
                        "centimeters"
                            | "meters"
                            | "kilograms"
                            | "seconds"
                            | "USD"
                            | "JPY"
                            | "cm"
                            | "kg"
                    )
                {
                    out(
                        "unit",
                        i + 4,
                        i + 4 + unit.len(),
                        root.len() - key.len(),
                        root.len(),
                    );
                    if root != head && !head[root.len() + 4..].is_empty() {
                        out("of", root.len() + 4, i, root.len() - key.len(), root.len());
                    }
                }
            }
        }
        for (i, _) in s.match_indices(" per ") {
            let lhs = s[..i]
                .rsplit(|x: char| !x.is_alphabetic())
                .next()
                .unwrap_or("");
            let rhs = s[i + 5..]
                .split(|x: char| !x.is_alphabetic())
                .next()
                .unwrap_or("");
            if !lhs.is_empty() && !rhs.is_empty() {
                out("per", i + 5, i + 5 + rhs.len(), i - lhs.len(), i)
            }
        }
    }
}
fn prefix<'a>(r: &str, items: &'a str) -> Option<&'a str> {
    items.split(' ').find(|u| {
        r.strip_prefix(u).is_some_and(|tail| {
            !u.is_ascii() || !tail.starts_with(|x: char| x.is_ascii_alphabetic())
        })
    })
}

fn fragment(left: &str) -> bool {
    let mut prev = left.chars().rev();
    matches!(prev.next(), Some(',' | '.' | ':' | '/' | '-' | ' ' | ' '))
        && prev.next().is_some_and(|x| x.is_numeric())
}
fn scale(w: &str) -> bool {
    matches!(
        w,
        "millions" | "billions" | "millones" | "milhões" | "bilhões" | "milliards"
    )
}

fn coordinated(left: &str) -> bool {
    let mut words = left.split_whitespace().rev();
    matches!(
        words.next(),
        Some("y" | "e" | "et" | "and" | "or" | "ó" | "a" | "à" | "to")
    ) && words
        .next()
        .is_some_and(|prev| prev.ends_with(|x: char| x.is_numeric()))
}
