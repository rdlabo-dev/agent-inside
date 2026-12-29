use crate::types::{Graph, Label, Point, Span, Term};
use crate::words::{finder, first, han, prefix, suffix, western};

#[rustfmt::skip]
const UNITS:&[Term]=&[
 ("mm","mm"),("cm","cm"),("km","km"),("m","m"),("meters","m"),("metres","m"),("metros","m"),
 ("ミリメートル","mm"),("センチメートル","cm"),("メートル","m"),("厘米","cm"),("毫米","mm"),("米","m"),
 ("mg","mg"),("kg","kg"),("g","g"),("grams","g"),("kilograms","kg"),("kilos","kg"),("公斤","kg"),("千克","kg"),("克","g"),
 ("ml","mL"),("l","L"),("liters","L"),("litres","L"),("litros","L"),("毫升","mL"),("升","L"),
 ("wh","Wh"),("kwh","kWh"),("%","%"),("％","%"),("°c","°C"),
 ("ms","ms"),("s","s"),("min","min"),("h","h"),("seconds","s"),("minutes","min"),("hours","h"),
 ("segundos","s"),("minutos","min"),("horas","h"),("秒","s"),("分","min"),("分钟","min"),("時間","h"),("小时","h"),
 ("人","person"),("名","person"),("位","person"),("people","person"),("person","person"),
 ("persons","person"),("guest","person"),("guests","person"),("personas","person"),("persona","person"),
 ("円","JPY"),("日元","JPY"),("jpy","JPY"),("yen","JPY"),("usd","USD"),("dollars","USD"),
 ("eur","EUR"),("euros","EUR"),("gbp","GBP"),("cny","CNY"),("元","CNY"),
 ("匹","匹"),("個","個"),("件","件"),("台","台"),("冊","冊"),("本","本"),("枚","枚"),
 ("泊","泊"),("席","席"),("日間","日間"),("日","日"),("年","年"),("歳","歳"),
 ("只","只"),("张","张"),("个","个"),("辆","辆"),("间","间"),("份","份"),
 ("days","days"),("nights","nights"),("días","días"),("noches","noches")
];
#[rustfmt::skip]
const LEFT:&[Term]=&[
 (">=","gte"),("≥","gte"),("<=","lte"),("≤","lte"),("<","lt"),(">","gt"),("=","eq"),
 ("at least","gte"),("at most","lte"),("no more than","lte"),("no less than","gte"),("no later than","lte"),("no earlier than","gte"),
 ("over","gt"),("under","lt"),("more than","gt"),("less than","lt"),("below","lt"),("above","gt"),("up to","lte"),
 ("at or after","gte"),("at or before","lte"),("before","lt"),("after","gt"),("exactly","eq"),
 ("al menos","gte"),("como mínimo","gte"),("como máximo","lte"),("más de","gt"),("menos de","lt"),
 ("a partir de las","gte"),("antes de las","lt"),("después de las","gt"),("hasta","lte"),
 ("最低","gte"),("最大","lte"),("不超过","lte"),("不少于","gte"),("至少","gte"),("至多","lte"),
 ("最多","lte"),("低于","lt"),("小于","lt"),("大于","gt"),("高于","gt"),("超过","gt")];
#[rustfmt::skip]
const RIGHT:&[Term]=&[
 ("以上","gte"),("以下","lte"),("超","gt"),("未満","lt"),("以降","gte"),("以前","lte"),
 ("以后","gte"),("之后","gt"),("之前","lt"),("以内","lte"),("まで","lte"),("より大き","gt"),("より小さ","lt")];

fn comparison(s: &str, p: &Point, g: &mut Graph) {
    let pre = s[..p.start].trim_end();
    let post = s[p.end..].trim_start();
    let left = suffix(pre, LEFT).map(|(n, op)| (pre.len() - n..pre.len(), op));
    let right =
        prefix(post, RIGHT).map(|(n, op)| (s.len() - post.len()..s.len() - post.len() + n, op));
    let Some((at, op)) = (match (left, right) {
        (Some(x), None) | (None, Some(x)) => Some(x),
        _ => None,
    }) else {
        return;
    };
    if pre[..at.start.min(pre.len())].ends_with("not ")
        || post.starts_with("以下ではない")
        || post.starts_with("以上ではない")
    {
        return;
    }
    let i = g.node("operator", at, op, "syntax");
    g.link(p.id, "comparison", i, "syntax");
}

pub fn definition(s: &str, g: &mut Graph) {
    // A field definition may mention two incompatible units. Do not choose the last one.
    let mut one: Option<(Span, Label)> = None;
    let find = finder(s);
    for &(w, v) in UNITS {
        let Some(at) = find(w) else { continue };
        if !s[at.end..].trim().is_empty()
            && !s[at.end..].starts_with([')', '）', '。', '.', ',', ' '])
            && !s[at.end..].starts_with("で表")
        {
            continue;
        }
        if at.start > 0 && !s[..at.start].ends_with(['(', '（', ' ', 'を', ':', '/']) {
            continue;
        }
        if v == "person" && at.start > 0 && s[..at.start].ends_with("per ") {
            continue;
        }
        if one.as_ref().is_some_and(|x| x.1 != v) {
            one = None;
            break;
        }
        one = Some((at, v));
    }
    let mut unit = None;
    if let Some((at, v)) = one {
        unit = Some(g.node("unit", at, v, "lexical"))
    }
    if let Some((at, v)) = first(
        s,
        &[
            ("per person", "person"),
            ("per guest", "person"),
            ("por persona", "person"),
            ("1人あたり", "person"),
            ("一人あたり", "person"),
            ("每人", "person"),
            ("total", "total"),
            ("合計", "total"),
            ("总计", "total"),
        ],
    ) {
        let i = g.node("property", at, v, "lexical");
        if let Some(u) = unit {
            g.link(u, if v == "total" { "total" } else { "per" }, i, "lexical")
        }
    }
}

fn amount(s: &str, start: usize, end: usize, g: &mut Graph) -> Option<Point> {
    let pre = s[..start].trim_end();
    let rest = s[end..].trim_start();
    let preunit = suffix(
        pre,
        &[
            ("¥", "JPY"),
            ("￥", "JPY"),
            ("€", "EUR"),
            ("usd", "USD"),
            ("eur", "EUR"),
            ("jpy", "JPY"),
        ],
    );
    let tail = prefix(rest, UNITS);
    let (at, u, lo, hi) = match (preunit, tail) {
        (None, Some((n, unit))) => {
            let x = s.len() - rest.len();
            if rest[n..].starts_with(['/', '²', '³', '^', '_', '%'])
                || rest[n..].starts_with("per ")
            {
                return None;
            }
            (x..x + n, unit, start, x + n)
        }
        (Some((n, unit)), None) => (pre.len() - n..pre.len(), unit, pre.len() - n, end),
        _ => return None,
    };
    if at.start == end && u == "person" && s[hi..].starts_with(['目', '前', '用', '称']) {
        return None;
    }
    let id = g.node("value", start..end, &s[start..end], "syntax");
    let owner = g.node("unit", at, u, "syntax");
    g.link(id, "unit", owner, "syntax");
    // Classifier constructions retain the original noun, even for an unseen subject.
    let rem = &s[hi..];
    let noun = if matches!(u, "匹" | "個" | "本" | "冊" | "枚" | "台" | "件") {
        rem.strip_prefix('の')
    } else if matches!(u, "只" | "个" | "张" | "辆") {
        Some(rem)
    } else {
        None
    };
    if let Some(words) = noun {
        let mut n = words.len() - words.trim_start_matches(han).len();
        if n == 0 && rem.starts_with('の') {
            let name = words.trim_start_matches(|c| {
                matches!(c, 'ぁ'..='ん') && !matches!(c, 'を' | 'は' | 'に' | 'が' | 'の' | 'で')
            });
            if name.is_empty() || name.starts_with(['を', 'は', 'に', 'が', 'の', 'で']) {
                n = words.len() - name.len()
            }
        }
        if (1..=30).contains(&n) {
            let i = s.len() - words.len();
            let head = g.node("entity", i..i + n, &words[..n], "lexical");
            g.link(head, "quantity", id, "lexical");
        }
    }
    Some(Point {
        id,
        start: lo,
        end: hi,
        unit: u,
    })
}
fn has_id_prefix(s: &str) -> bool {
    s.ends_with(western)
        || s.ends_with(['.', '_', '/', '-', '−', '+', ':'])
        || s.trim_end().ends_with(['〜', '～', '–', '~'])
}

pub fn is_range(s: &str) -> bool {
    matches!(
        s,
        "–" | "~" | "〜" | "～" | "-" | "to" | "から" | "至" | "a"
    )
}

pub fn scan(s: &str, g: &mut Graph) -> Vec<Point> {
    let mut points = Vec::new();
    // Without locale evidence, grouping and decimal marks are ambiguous.
    if s.as_bytes()
        .windows(3)
        .any(|x| x[1] == b',' && x[0].is_ascii_digit() && x[2].is_ascii_digit())
    {
        return points;
    }
    let mut cursor = 0;
    while let Some(offset) = s[cursor..].find(|c: char| c.is_ascii_digit()) {
        let start = cursor + offset;
        let mut end = start + s[start..].bytes().take_while(u8::is_ascii_digit).count();
        cursor = end;
        let pre = &s[..start];
        let range = points
            .last()
            .is_some_and(|p: &Point| p.end <= start && is_range(s[p.end..start].trim()));
        if !range
            && (has_id_prefix(pre)
                || pre
                    .strip_suffix(" to ")
                    .is_some_and(|v| v.ends_with(|c: char| c.is_ascii_digit())))
        {
            continue;
        }
        if end - start == 4
            && let Some((after, calendar)) = crate::time::date(s, start, g)
        {
            cursor = after;
            if let Some(n) = calendar {
                comparison(s, &n, g);
                points.push(n);
            }
            continue;
        }
        if let Some(n) = crate::time::clock(s, start, end, g) {
            comparison(s, &n, g);
            cursor = n.end;
            points.push(n);
            continue;
        }
        if s[end..].starts_with('.') && s.as_bytes().get(end + 1).is_some_and(u8::is_ascii_digit) {
            end += 1 + s[end + 1..].bytes().take_while(u8::is_ascii_digit).count();
            cursor = end;
        }
        if end - start > 24 || s[end..].starts_with([':', '/', '~', '-', '+', '〜', '～', '–'])
        {
            continue;
        }
        if let Some(n) = amount(s, start, end, g) {
            comparison(s, &n, g);
            cursor = n.end;
            points.push(n);
        }
    }
    for pair in points.windows(2) {
        let [l, r] = pair else { continue };
        if l.end > r.start {
            continue;
        }
        let between = s[l.end..r.start].trim();
        if l.unit == "person"
            && s[l.start..l.end].starts_with('1')
            && !s[l.start + 1..l.end].starts_with(|c: char| c.is_ascii_digit())
            && matches!(r.unit, "USD" | "EUR" | "JPY" | "CNY")
            && matches!(between, "" | "あたり" | "につき")
        {
            g.link(r.id, "per", l.id, "syntax");
        }
    }
    if let Some((at, _)) = first(
        s,
        &[
            ("per person", "person"),
            ("por persona", "person"),
            ("每人", "person"),
            ("一人あたり", "person"),
        ],
    ) && let [x] = points.as_slice()
    {
        let j = g.node("unit", at, "person", "lexical");
        g.link(x.id, "per", j, "lexical");
    }
    points
}
