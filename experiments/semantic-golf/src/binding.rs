// Surface forms only. Do not infer a language or assign a hidden POS tag.
use crate::Emit;

fn word(c: char) -> bool {
    c.is_alphabetic()
        || matches!(c,'\u{900}'..='\u{963}'|'\u{e31}'..='\u{e4e}'|'\u{300}'..='\u{36f}')
}
fn listed(list: &str, item: &str) -> bool {
    !item.is_empty() && list.split_ascii_whitespace().any(|x| x == item)
}
// Shared head lexicon and optional lower-precision forms for stage 17.
fn broad(s: &str) -> bool {
    matches!(
        s,
        "personas"
            | "países"
            | "meses"
            | "artiklan"
            | "artiklassa"
            | "negara"
            | "jiwa"
            | "orang"
            | "tahun"
            | "тысяч"
            | "миллионов"
            | "kg"
            | "km"
            | "cm"
            | "mm"
    )
}

fn basic(s: &str) -> bool {
    matches!(
        s,
        "years"
            | "hours"
            | "times"
            | "months"
            | "days"
            | "day"
            | "year"
            | "weeks"
            | "minutes"
            | "people"
            | "points"
            | "seats"
            | "guests"
            | "rooms"
            | "items"
            | "Jahren"
            | "Jahre"
            | "Tagen"
            | "Tage"
            | "Meter"
            | "Metern"
            | "Millionen"
            | "Minuten"
            | "Einwohner"
            | "Menschen"
            | "Stunden"
            | "Personen"
            | "puntos"
            | "semanas"
            | "kilos"
            | "años"
            | "minutos"
            | "días"
            | "kilómetros"
            | "horas"
            | "heures"
            | "millions"
            | "milliards"
            | "kilomètres"
            | "matchs"
            | "personnes"
            | "mois"
            | "jours"
            | "ans"
            | "mètres"
            | "pontos"
            | "dias"
            | "pessoas"
            | "passageiros"
            | "anos"
            | "escudos"
            | "hectares"
            | "vagas"
            | "quilómetros"
            | "vuotta"
            | "prosenttia"
            | "jäsentä"
            | "ihmistä"
            | "vuoden"
            | "artikla"
            | "år"
            | "kr"
            | "kronor"
            | "procent"
            | "miljoner"
            | "dagar"
            | "röster"
            | "miljarder"
            | "månader"
            | "tuổi"
            | "giờ"
            | "người"
            | "phút"
            | "giây"
            | "tháng"
            | "kali"
            | "menit"
            | "unit"
            | "Hektar"
            | "Spielen"
            | "Gemeinden"
            | "лет"
            | "процентов"
            | "человек"
            | "рублей"
            | "миллиардов"
            | "долларов"
            | "метров"
            | "часов"
            | "километров"
            | "फीसदी"
            | "रुपये"
            | "लोग"
            | "लोगों"
            | "साल"
            | "सीटों"
            | "किलोमीटर"
            | "फुट"
            | "बजे"
            | "मीटर"
            | "मिनट"
            | "वर्ष"
            | "yaşında"
            | "kişi"
            | "gün"
            | "dakika"
            | "yıl"
            | "adet"
            | "tane"
            | "bardak"
            | "dolarlık"
            | "yılda"
            | "YTL"
    )
}

fn range(left: &str) -> bool {
    let mut w = left.split_whitespace().rev();
    matches!(
        w.next(),
        Some(
            "или"
                | "o"
                | "-"
                | "–"
                | "—"
                | "~"
                | "×"
                | "x"
                | "до"
                | "на"
                | "och"
                | "eller"
                | "ja"
                | "eikä"
                | "und"
                | "bis"
                | "ou"
                | "से"
                | "و"
                | "dan"
                | "sampai"
                | "và"
        )
    ) && w.next().is_some_and(|x| x.ends_with(char::is_numeric))
}
pub fn bind(s: &str, a: usize, b: usize, strict: bool, out: &mut Emit<'_>) {
    let left = &s[..a];
    let right = &s[b..];
    let r = right.trim_start();
    let i = s.len() - r.len();
    let prev = left.trim_end();

    let initial = left.chars().next_back();
    let digits = s[a..b].chars().count();
    if prev.ends_with(['-', '–', '×', '/'])
        || prev.ends_with(" e os")
        || prev.ends_with("casi")
        || prev.ends_with(['“', '"'])
        || prev
            .strip_suffix(',')
            .is_some_and(|v| v.ends_with(char::is_numeric))
        || range(left)
        || left.ends_with(" de ")
            && [
                "menos de ",
                "más de ",
                "cerca de ",
                "près de ",
                "Más de ",
                "mais de ",
            ]
            .iter()
            .any(|m| left.ends_with(m))
    {
        return;
    }
    if initial.is_some_and(|x| matches!(x, '-' | '–' | '/' | '+' | '~' | '〜' | '至' | '第' | '№'))
        || prev.ends_with(|c: char| c.is_numeric())
    {
        return;
    }

    let quantity = |p: usize, q: usize, out: &mut Emit<'_>| out("quantity", a, b, p, q);
    if i == b {
        for label in [
            "年代",
            "年間",
            "世紀",
            "世纪",
            "公里",
            "平方公里",
            "年度",
            "个月",
            "月份",
            "㎞",
        ] {
            if r.starts_with(label) && (!strict || matches!(label, "公里" | "平方公里" | "㎞"))
            {
                quantity(i, i + label.len(), out);
                return;
            }
        }
        if let Some(
            mark @ ('日' | '月' | '年' | '歳' | '歲' | '世' | '次' | '回' | '名' | '人' | '円'
            | '天'),
        ) = r.chars().next()
        {
            let tail = &r[mark.len_utf8()..];
            if tail.is_empty() || tail.starts_with(|x: char| "はをにとのがで、。，）」".contains(x))
            {
                if !strict
                    || (mark == '人' && digits > 1)
                    || matches!(mark, '日' | '月' | '年' | '歳' | '歲')
                {
                    quantity(i, i + mark.len_utf8(), out)
                }
            }
            return;
        }
    }
    if initial.is_some_and(char::is_whitespace) {
        let before = prev.rsplit(|c| !word(c)).next().unwrap_or("");
        let date = digits == 4 && s[a..b].starts_with(['1', '2']);
        if digits == 4 && !r.is_empty() && !r.starts_with(['-', '–']) {
            for era in ["พ.ศ.", "ค.ศ."] {
                if prev.ends_with(era) {
                    quantity(prev.len() - era.len(), prev.len(), out);
                    return;
                }
            }
        }
        if digits <= 2
            && listed("อายุ จำนวน ร้อยละ หมู่", before)
            && !right.starts_with(['.', ',', '/'])
        {
            quantity(prev.len() - before.len(), prev.len(), out);
            return;
        }
        if date
            && listed(
                "عام سنة العام vuonna Vuonna vuoden Vuoden tahun Tahun",
                before,
            )
            && !right.starts_with(['-', '/', '–'])
        {
            quantity(prev.len() - before.len(), prev.len(), out);
            return;
        }
        if (listed("مدة مساحة سعر سباق عمق زيادة معدل", before)
            || (before == "يوم" && digits <= 2)
            || (!strict && listed("قيمة نسبة يومي", before)))
            && !right.starts_with(['،', '.', ','])
            && !right.starts_with(['-', '/', '–'])
        {
            quantity(prev.len() - before.len(), prev.len(), out);
            return;
        }
    }
    if r.starts_with('%')
        && i == b
        && right[1..].starts_with(char::is_whitespace)
        && left
            .chars()
            .rev()
            .take(24)
            .any(|c| matches!(c, '가'..='힣'))
    {
        quantity(i, i + 1, out);
        return;
    }
    if r.starts_with('%')
        && !strict
        && !r[1..].starts_with(word)
        && !left
            .chars()
            .rev()
            .take(25)
            .any(|c| matches!(c, '\u{600}'..='\u{6ff}'))
    {
        quantity(i, i + 1, out);
        return;
    }
    if i == b || digits > 3 || initial.is_some_and(word) {
        return;
    }
    let end = r.find(|c| !word(c)).unwrap_or(r.len());
    let next = &r[..end];
    let rest = &r[end..];
    if rest.starts_with(['-', '/']) || rest.starts_with(char::is_numeric) {
        return;
    }
    if basic(next) || (!strict && broad(next)) {
        quantity(i, i + end, out);
    } else if (!strict || (a == 0 && rest.trim().is_empty()))
        && next.ends_with('s')
        && next.len() >= 5
        && next.starts_with(char::is_lowercase)
        && !crate::scale(next)
        && (rest.trim().is_empty() || rest.starts_with([',', '.', '!', '?', ';']))
    {
        quantity(i, i + end, out)
    }
}
