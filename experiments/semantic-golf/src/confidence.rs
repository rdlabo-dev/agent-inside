// Ordered evidence, not probabilities. Compare nested selections of the same
// candidate pool so the cost of abstention is measurable.
use crate::{binding, Emit};

#[derive(Clone, Copy, PartialEq, PartialOrd)]
enum Evidence {
    Ambiguous,
    Supported,
    Strong,
}
use Evidence::*;

fn accepts(stage: u8, evidence: Evidence) -> bool {
    match stage {
        21 => true,
        22 => evidence >= Supported,
        _ => evidence == Strong,
    }
}

fn token(c: char) -> bool {
    c.is_alphanumeric() || matches!(c,'_'|'\u{300}'..='\u{36f}'|'\u{900}'..='\u{963}')
}

fn conflicting_suffix(tail: &str) -> bool {
    tail.starts_with(token)
        || tail.starts_with(['/', ':', '-', '–', '~', '^', '×'])
        || tail.trim_start().starts_with(['/', '–', '×', '-', '—'])
        || tail
            .strip_prefix(['.', ','])
            .is_some_and(|x| x.starts_with(char::is_numeric))
}

// Strict boundaries, including for a unit containing an internal hyphen.
// Keep case significant for bits, bytes and metric prefixes.
fn spaced(r: &str) -> Option<&str> {
    for unit in [
        "MBit/s", "KBit/s", "GB/s", "MB/s", "Gbit/s", "Mbit/s", "km/h",
    ] {
        if r.strip_prefix(unit)
            .is_some_and(|tail| !conflicting_suffix(tail))
        {
            return Some(unit);
        }
    }
    let w = r.split(|c: char| !token(c) && c != '-').next()?;
    if conflicting_suffix(&r[w.len()..]) {
        return None;
    }
    matches!(
        w,
        "Pfennige"
            | "GBP"
            | "USD"
            | "EUR"
            | "US-Dollar-Cent"
            | "Euros"
            | "Megahertz"
            | "Megabit"
            | "Sterlin"
            | "membros"
            | "tripulantes"
            | "ducados"
            | "usuarios"
            | "artículos"
            | "acciones"
            | "localidades"
            | "metros"
            | "apartamentos"
            | "lugares"
            | "punnan"
            | "dollarin"
            | "euron"
            | "vuodessa"
            | "kuukautta"
            | "päivää"
            | "tunnin"
            | "viikkoa"
            | "ihmisen"
            | "месяца"
            | "тысячи"
            | "миллиардов"
            | "имён"
            | "членов"
            | "доллара"
            | "человек"
            | "европейцев"
            | "рубля"
            | "년이"
            | "년대에는"
            | "년에도"
            | "년으로"
            | "개국"
            | "개"
            | "인당"
            | "시간"
            | "시간이"
            | "개월간"
            | "일간"
            | "명"
            | "명이"
            | "달러"
            | "달러를"
            | "명이었다"
            | "곳"
            | "회"
            | "Prozent"
            | "Prozentpunkte"
            | "Prozentpunkten"
            | "Milliarden"
            | "Mark"
            | "DM"
            | "Euro"
            | "Dollar"
            | "US-Dollar"
            | "Pfennig"
            | "Cent"
            | "Franken"
            | "Pfund"
            | "Schilling"
            | "Yen"
            | "Mitarbeiter"
            | "Mitarbeitern"
            | "Nutzer"
            | "Benutzer"
            | "Kunden"
            | "Teilnehmer"
            | "Besucher"
            | "Unternehmen"
            | "Arbeitsplätze"
            | "Arbeitsplätzen"
            | "Mitarbeiterinnen"
            | "Mitglieder"
            | "Geräte"
            | "Rechner"
            | "Computer"
            | "Stück"
            | "Exemplare"
            | "Seiten"
            | "Monate"
            | "Wochen"
            | "Sekunden"
            | "Kilometer"
            | "Kilometern"
            | "Zentimeter"
            | "Millimeter"
            | "Kilogramm"
            | "Tonnen"
            | "Hz"
            | "kHz"
            | "KHz"
            | "MHz"
            | "GHz"
            | "THz"
            | "kByte"
            | "KByte"
            | "MByte"
            | "GByte"
            | "TByte"
            | "KBit"
            | "MBit"
            | "GB"
            | "MB"
            | "TB"
            | "KB"
            | "kB"
            | "KiB"
            | "MiB"
            | "GiB"
            | "TiB"
            | "Bytes"
            | "Bit"
            | "bits"
            | "Watt"
            | "Volt"
            | "kW"
            | "MW"
            | "kWh"
            | "ms"
            | "dpi"
            | "Pixel"
            | "Megabyte"
            | "Gigabyte"
            | "persen"
            | "rupiah"
            | "dolar"
            | "Mbps"
            | "vezes"
            | "municípios"
            | "unidades"
            | "graus"
            | "grados"
            | "millas"
            | "toneladas"
            | "partidos"
            | "semaines"
            | "membres"
            | "tasses"
            | "francs"
            | "millimètres"
            | "centimètres"
            | "kilogrammes"
            | "dollaria"
            | "puntaa"
            | "euroa"
            | "pund"
            | "års"
            | "timmar"
            | "euro"
            | "евро"
            | "минуты"
            | "фунтов"
            | "голосов"
            | "детей"
            | "градусов"
            | "МВт"
            | "баллов"
            | "матчах"
            | "metre"
            | "yıldan"
            | "kişinin"
            | "kişiye"
            | "milyara"
            | "वर्षों"
            | "मिलियन"
            | "बिलियन"
            | "년"
            | "년에는"
            | "년의"
            | "년대"
            | "년대에"
            | "년에"
            | "년까지"
            | "년부터"
            | "년간"
            | "세기"
            | "세기에"
            | "만"
            | "억"
            | "조"
            | "개월"
            | "미터"
            | "세"
            | "명의"
            | "개의"
            | "차"
    )
    .then_some(w)
}

fn proposal<'a>(left: &str, number: &str, right: &'a str) -> Option<&'a str> {
    let r = right.trim_start();
    if r.len() != right.len() {
        if left.ends_with(token) {
            return None;
        }
        return spaced(r);
    }
    if r.strip_prefix('％')
        .is_some_and(|tail| tail.starts_with(['か', 'ま', 'だ', 'へ', 'と', 'を']))
        && left
            .chars()
            .rev()
            .take(32)
            .chain(r.chars().take(32))
            .any(|c| matches!(c, 'ぁ'..='ヿ'))
    {
        return Some("％");
    }
    for w in ["ポンド", "ユーロ", "ドル", "週間", "か月", "カ月", "ヶ月"] {
        if r.strip_prefix(w).is_some_and(|t| {
            t.starts_with([
                '以', '相', '分', '超', '程', 'を', 'で', 'に', 'か', 'だ', 'と', 'す', 'ま',
            ])
        }) {
            return Some(w);
        }
    }
    if let Some(tail) = r.strip_prefix("年代") {
        if tail.starts_with(['的', '，', '。']) {
            return Some("年代");
        }
    }
    if let Some(tail) = r.strip_prefix("世紀") {
        if tail.starts_with(['的', '，', '。', '時', '起', '與']) {
            return Some("世紀");
        }
    }
    if left.ends_with(['於', '在', '自', '從', '至'])
        && number.len() == 4
        && number.starts_with(['1', '2'])
        && r.strip_prefix('年').is_some_and(|t| {
            t.starts_with([
                '進', '選', '開', '通', '增', '獲', '完', '生', '建', '舉', '成', '投', '轉', '死',
                '被', '已', '接', '正', '發', '至', '出', '提', '加', '首', '簽', '推', '由', '創',
                '收', '公', '新', '設', '的', '作',
            ])
        })
    {
        return Some("年");
    }
    for w in [
        "ポンド",
        "ユーロ",
        "ドル",
        "週間",
        "日間",
        "時間",
        "か月",
        "カ月",
        "ヶ月",
        "枚",
        "％",
    ] {
        if r.strip_prefix(w).is_some_and(|tail| {
            tail.is_empty() || tail.starts_with(|c: char| "とのをにはがで、。，）」".contains(c))
        }) {
            return Some(w);
        }
    }
    None
}

fn confidence(s: &str, a: usize, b: usize, c: usize, d: usize) -> Evidence {
    let head = &s[c..d];
    let left = s[..a].trim_end();
    let mut words = left.split_whitespace().rev();
    let prior = words.next().unwrap_or("");
    let right = &s[b..];
    let rest = &s[d..];
    // Punctuation after a digit may be separated by whitespace in the
    // reconstructed text. Avoid accepting the last component as a count.

    let previous = words.next().unwrap_or("");
    let digit = |s: &str| s.ends_with(char::is_numeric);
    if left.ends_with(['—', '–', '−', '～', '≈', '±', '+', '/', '×'])
        || left
            .strip_suffix([',', '.', '،', ':'])
            .is_some_and(|s| digit(s.trim_end()))
        || (matches!(
            prior,
            "auf"
                | "bis"
                | "et"
                | "und"
                | "e"
                | "to"
                | "or"
                | "oder"
                | "and"
                | "和"
                | "ve"
                | "y"
                | "o"
        ) && digit(previous.trim_end_matches([',', ';'])))
        || matches!(
            prior,
            "около"
                | "более"
                | "менее"
                | "примерно"
                | "dari"
                | "sekitar"
                | "Max."
                | "Min."
                | "ca."
                | "gut"
                | "bis"
                | "knapp"
                | "fast"
                | "Cerca"
                | "casi"
        )
        || left.ends_with("bis zu")
        || left.ends_with("menos de")
        || left.ends_with("más de")
        || right.starts_with(['–', '—', '-', '/', '~']) && d <= a
    {
        return Ambiguous;
    }
    // Counters and magnitude words can modify a later noun. Calendar
    // names can also introduce a full date with a different head.
    if matches!(
        head,
        "adet"
            | "demet"
            | "tane"
            | "ribu"
            | "Mio"
            | "dia"
            | "مدة"
            | "يوم"
            | "Ocak"
            | "Şubat"
            | "Mart"
            | "Nisan"
            | "Mayıs"
            | "Haziran"
            | "Temmuz"
            | "Ağustos"
            | "Eylül"
            | "Ekim"
            | "Kasım"
            | "Aralık"
    ) {
        return Ambiguous;
    }
    if head == "£"
        && left
            .chars()
            .rev()
            .take(32)
            .chain(right.chars().take(32))
            .any(|c| matches!(c, '\u{900}'..='\u{97f}'))
    {
        return Ambiguous;
    }
    if d <= a {
        // A prefixed label competing with an explicit count or unit is unsafe.
        let after = right
            .trim_start()
            .split(|x: char| !token(x))
            .next()
            .unwrap_or("");
        if matches!(
            after,
            "kg" | "km"
                | "MHz"
                | "years"
                | "guests"
                | "seats"
                | "items"
                | "days"
                | "hours"
                | "people"
        ) || right.trim_start().starts_with(['%', '％'])
        {
            return Ambiguous;
        }
        if matches!(head, "$" | "anos")
            || (head == "tahun" && digit(previous))
            || right.starts_with(token)
        {
            return Ambiguous;
        }
        return Supported;
    }
    if head == "％"
        && !left
            .chars()
            .rev()
            .take(32)
            .chain(rest.chars().take(32))
            .any(|c| matches!(c, 'ぁ'..='ヿ'))
    {
        return Ambiguous;
    }
    if head == "%" {
        let dev = |c| matches!(c, '\u{900}'..='\u{97f}');
        if left
            .chars()
            .rev()
            .take(32)
            .chain(rest.chars().take(32))
            .any(dev)
            || conflicting_suffix(rest)
            || rest.trim_start().starts_with('%')
        {
            return Ambiguous;
        }
        return Supported;
    }
    if matches!(head, "年" | "月" | "日") {
        // A short calendar component inside a joined date must be in range.
        if (head == "月"
            && left.ends_with('年')
            && !s[a..b].parse::<u8>().is_ok_and(|v| (1..=12).contains(&v)))
            || (head == "日"
                && left.ends_with('月')
                && !s[a..b].parse::<u8>().is_ok_and(|v| (1..=31).contains(&v)))
        {
            return Ambiguous;
        }
        // Some conventions attach all parts to the final marker. Others
        // attach each part locally. Abstain on non-local dates.
        if c != b {
            return Ambiguous;
        }
        return if rest.starts_with(|c: char| "はをにとのがで".contains(c)) {
            Strong
        } else {
            Supported
        };
    }
    if right.starts_with(char::is_whitespace) {
        // A rate, a mixed measurement or the first part of a compound
        // requires more than a single-token attachment.
        if conflicting_suffix(rest)
            || rest.starts_with(['’', '\''])
            || rest.trim_start().starts_with(char::is_numeric)
            || (matches!(
                head,
                "MByte"
                    | "KByte"
                    | "GB"
                    | "MB"
                    | "GHz"
                    | "MHz"
                    | "Mark"
                    | "Euro"
                    | "Dollar"
                    | "Kilometer"
                    | "Monate"
                    | "Bit"
            ) && (rest.trim_start().starts_with(char::is_uppercase)
                && !rest.trim_start().starts_with("RAM")
                || left.ends_with('(')
                || rest.trim_start().starts_with(')')))
            || (head == "års" && b - a == 4)
            || (head == "tahun" && digit(previous))
        {
            return Ambiguous;
        }
        // Promote only direct, separated heads with a stable form.
        if matches!(
            head,
            "Euro"
                | "Mark"
                | "Dollar"
                | "US-Dollar"
                | "Prozent"
                | "Milliarden"
                | "Millionen"
                | "MHz"
                | "KByte"
                | "MByte"
                | "GHz"
                | "GByte"
                | "DM"
                | "Pfennig"
                | "Jahren"
                | "Jahre"
                | "minutes"
                | "guests"
                | "days"
                | "weeks"
                | "hours"
                | "years"
                | "months"
                | "seats"
                | "frogs"
                | "tokens"
                | "ans"
                | "años"
                | "artiklan"
                | "jäsentä"
                | "лет"
                | "लोग"
                | "दिन"
                | "persen"
                | "년의"
                | "년에는"
                | "년에"
                | "세기"
        ) {
            return Strong;
        }
    }
    Supported
}

pub fn bind(s: &str, a: usize, b: usize, stage: u8, out: &mut Emit<'_>) {
    let mut pair = None;
    binding::bind(s, a, b, 20, &mut |_, _, _, c, d| pair = Some((c, d)));
    let left = &s[..a];
    let right = &s[b..];
    let prev = left.trim_end();
    if prev.ends_with('£') {
        if right.trim_start().starts_with(char::is_numeric) {
            return;
        }
        let next = right.split_whitespace().next().unwrap_or("");
        if right.starts_with(token)
            || right
                .strip_prefix(['.', ','])
                .is_some_and(|t| t.starts_with(char::is_numeric))
            || matches!(
                next,
                "million" | "millions" | "billion" | "milliards" | "thousand" | "mil" | "milhões"
            )
        {
            return;
        }
        pair = Some((prev.len() - '£'.len_utf8(), prev.len()))
    }
    if pair.is_none() && b - a == 4 && s[a..b].starts_with(['1', '2']) && left.len() > prev.len() {
        let prior = prev.split_whitespace().next_back().unwrap_or("");
        if matches!(prior, "Vuoteen" | "Vuodesta" | "Vuodelta") {
            pair = Some((prev.len() - prior.len(), prev.len()))
        }
    }
    if pair.is_none() {
        if prev.ends_with(['-', '–', '/', '+', '×', '~', '第', '$', '€', '£', '¥'])
            || prev.ends_with(char::is_numeric)
            || binding::range(left)
        {
            return;
        }
        if let Some(w) = proposal(left, &s[a..b], right) {
            let i = s.len() - right.trim_start().len();
            pair = Some((i, i + w.len()))
        }
    }
    if let Some((c, d)) = pair {
        if accepts(stage, confidence(s, a, b, c, d)) {
            out("quantity", a, b, c, d)
        }
    }
}

pub fn classifier(stage: u8, head: &str, explicit: bool) -> bool {
    let evidence = if explicit {
        Strong
    } else if head.chars().count() <= 3 {
        Supported
    } else {
        Ambiguous
    };
    accepts(stage, evidence)
}
