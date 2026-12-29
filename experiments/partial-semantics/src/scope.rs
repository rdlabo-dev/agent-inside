use crate::types::{Graph, Label, Term};
use crate::words::{contains, first, trimmed};
use crate::{events, numbers, time};

const NEG: &[Term] = &[
    ("do not", "not"),
    ("don't", "not"),
    ("don’t", "not"),
    ("never", "not"),
    ("not", "not"),
    ("no", "not"),
    ("nunca", "not"),
    ("しない", "not"),
    ("しません", "not"),
    ("せない", "not"),
    ("やめて", "not"),
    ("せず", "not"),
    ("ないで", "not"),
    ("禁止", "not"),
    ("不要", "not"),
    ("请勿", "not"),
    ("别", "not"),
    ("不允许", "not"),
    ("不得", "not"),
];

fn clause(raw: &str, offset: usize, g: &mut Graph, kind: Label) {
    let s = trimmed(raw);
    if s.is_empty() {
        return;
    }
    g.offset = offset + raw.len() - raw.trim_start_matches([' ', '\t', '\n', '\r', '　']).len();
    let neg = first(s, NEG).filter(|(at, _)| {
        &s[at.clone()] != "no"
            || ![" more than", " less than", " later than", " earlier than"]
                .iter()
                .any(|x| s[at.end..].starts_with(x))
    });
    if let Some((at, _)) = &neg
        && s[at.clone()].is_ascii()
        && events::action(&s[..at.start]).is_some()
    {
        return;
    }
    if contains(
        s,
        &[
            "not not",
            "don't not",
            "ないわけ",
            "しないでほしくない",
            "不是不",
            "no dejes de",
        ],
    ) {
        return;
    }
    let claim = first(
        s,
        &[
            ("が確定した", "confirmed"),
            ("を実行した", "executed"),
            ("が失敗した", "failed"),
            ("was confirmed", "confirmed"),
            ("has failed", "failed"),
            ("已确认", "confirmed"),
            ("已失败", "failed"),
        ],
    );
    g.mode = if kind != "capability" && neg.is_some() {
        "prohibition"
    } else if kind == "request" && claim.is_some() {
        "observation"
    } else if kind == "request" && s.ends_with("できる") {
        "capability"
    } else {
        kind
    };
    let day = time::relative(s, g);
    let before = (g.rows.len(), g.words.len(), g.count);
    let values = numbers::scan(s, g);
    for pair in values.windows(2) {
        let (a, b) = (&pair[0], &pair[1]);
        match s.get(a.end..b.start).map(str::trim) {
            Some("or" | "o" | "または" | "か" | "或" | "或者") => {
                g.link(a.id, "or", b.id, "syntax")
            }
            Some("and" | "y" | "と" | "かつ" | "和" | "并且") => {
                g.link(a.id, "and", b.id, "syntax")
            }
            Some(w) if a.unit == b.unit && numbers::is_range(w) => {
                g.link(a.id, "range", b.id, "syntax")
            }
            // Repeated assignments to the same measure can be a correction.
            _ if a.unit == b.unit => {
                g.rows.truncate(before.0);
                g.words.truncate(before.1);
                g.count = before.2;
                return;
            }
            _ => (),
        }
    }
    let pronoun = first(
        s,
        &[
            ("それ", ""),
            ("これ", ""),
            ("it", ""),
            ("that one", ""),
            ("eso", ""),
            ("它", ""),
            ("那个", ""),
        ],
    )
    .map(|(r, _)| g.node("reference", r.clone(), &s[r], "context"));
    let Some(event) = events::extract(s, g, pronoun.is_some()) else {
        return;
    };
    if let Some((at, state)) = claim {
        let i = g.node("state", at, state, "lexical");
        g.link(event, "result", i, "lexical");
    }
    if kind == "capability"
        && let Some((at, effect)) = first(
            s,
            &[
                ("read-only", "readOnly"),
                ("読み取り専用", "readOnly"),
                ("solo lectura", "readOnly"),
                ("只读", "readOnly"),
                ("writes to", "write"),
                ("書き込み", "write"),
                ("escribe en", "write"),
                ("写入", "write"),
            ],
        )
    {
        let i = g.node("property", at, effect, "lexical");
        g.link(event, "effect", i, "lexical");
    }
    if let Some((at, sym)) = neg {
        let i = g.node("operator", at, sym, "syntax");
        g.link(event, "negation", i, "syntax");
        if let Some((at, v)) = first(
            s,
            &[
                ("まだ", "yet"),
                ("yet", "yet"),
                ("todavía", "yet"),
                ("暂时", "yet"),
            ],
        ) {
            let i = g.node("property", at, v, "lexical");
            g.link(event, "modifier", i, "lexical");
        }
    }
    if let Some((at, sym)) = first(
        s,
        &[
            ("if", "if"),
            ("after approval", "approval"),
            ("承認後", "approval"),
            ("tras la aprobación", "approval"),
            ("批准后", "approval"),
            ("only if", "if"),
            ("si", "if"),
            ("なら", "if"),
            ("場合", "if"),
            ("如果", "if"),
            ("requires", "requires"),
            ("必須", "requires"),
            ("要承認", "requires"),
            ("requiere", "requires"),
            ("需要", "requires"),
        ],
    ) {
        let i = g.node("operator", at, sym, "syntax");
        g.link(event, "condition", i, "lexical")
    }
    if let Some(i) = day {
        g.link(event, "time", i, "lexical")
    }
    if let Some(i) = pronoun {
        g.link(event, "reference", i, "context")
    }
    for v in &values {
        let rel = if matches!(v.unit, "clock" | "date") {
            "time"
        } else {
            "argument"
        };
        g.link(event, rel, v.id, "lexical")
    }
}

fn sentence(s: &str, offset: usize, description: bool, question: bool, g: &mut Graph) {
    if s.is_empty()
        || contains(
            s,
            &[
                "しました",
                "していません",
                "してない",
                "しなかった",
                "していない",
            ],
        )
    {
        return;
    }
    let kind = if description {
        "capability"
    } else if question {
        "question"
    } else {
        "request"
    };
    let split = [
        " but ",
        " pero ",
        " however ",
        "ただし",
        "，但",
        " and do not ",
        " and don't ",
        " y no ",
    ]
    .iter()
    .filter_map(|w| s.find(w).map(|i| (i, *w)))
    .min_by_key(|p| p.0);
    if let Some((i, w)) = split {
        let end = i + if w.starts_with(" and ") {
            5
        } else if w.starts_with(" y ") {
            3
        } else {
            w.len()
        };
        clause(&s[..i], offset, g, kind);
        clause(&s[end..], offset + end, g, kind);
        return;
    }
    let mut start = 0;
    for (i, c) in s.char_indices() {
        if !matches!(c, ',' | '，' | '、') {
            continue;
        }
        let following = &s[i + c.len_utf8()..];
        if first(following, NEG).is_some() && events::action(&s[start..i]).is_some() {
            clause(&s[start..i], offset + start, g, kind);
            start = i + c.len_utf8();
        }
    }
    clause(&s[start..], offset + start, g, kind)
}

pub fn sentences(s: &str, description: bool, g: &mut Graph) {
    // A later correction can invalidate an earlier sentence. Never revive the old request.
    if s.contains(['「', '」', '『', '』', '“', '”', '"', '«', '»', '‘', '`'])
        || contains(
            s,
            &[
                "correction",
                "actually",
                "訂正",
                "やっぱり",
                "更正",
                "改为",
                "corrijo",
                "mejor dicho",
            ],
        )
    {
        return;
    }
    let mut start = 0;
    for (i, c) in s.char_indices() {
        if !matches!(c, '.' | '。' | '?' | '？' | '!' | '！' | ';' | '；' | '\n') {
            continue;
        }
        if c == '.' && s.as_bytes().get(i + 1).is_some_and(u8::is_ascii_digit) {
            continue;
        }
        sentence(&s[start..i], start, description, matches!(c, '?' | '？'), g);
        start = i + c.len_utf8();
    }
    sentence(&s[start..], start, description, false, g);
}
