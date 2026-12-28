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
pub fn bind(s: &str, a: usize, b: usize, stage: u8, out: &mut Emit<'_>) {
    let strict = stage != 17;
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
    if stage >= 19 {
        if let Some(prefix) = left.strip_suffix('$') {
            let after = r.split(|c| !word(c)).next().unwrap_or("");
            if !prefix.ends_with(word)
                && !right.starts_with(word)
                && !right.starts_with(['-', '–', '/'])
                && !right
                    .strip_prefix([',', '.'])
                    .is_some_and(|x| x.trim_start().starts_with(char::is_numeric))
                && !listed(
                    "million billion trillion thousand millions billions млн млрд тыс juta miliar triliun mil milhoes milhões",
                    after,
                )
            {
                quantity(a - 1, a, out)
            }
            return;
        }
        let prior = prev.split_whitespace().next_back().unwrap_or("");
        if (prior == "von"
            && prev
                .split_whitespace()
                .rev()
                .nth(1)
                .is_some_and(|w| w.ends_with(char::is_numeric)))
            || listed("Casi oder hingga kali Nomor No. 약 लगभग करीब", prior)
            || right
                .strip_prefix(['،', '٫', ',', '.'])
                .is_some_and(|x| x.starts_with(char::is_numeric))
        {
            return;
        }
        if let Some((p, q)) = extended(left, right, digits, b) {
            quantity(p, q, out);
            return;
        }
    }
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

// Bounded script context distinguishes joined calendar formats without a locale.
fn calendar(left: &str, r: &str) -> Option<usize> {
    let first = r.chars().next()?;
    if !"年月日".contains(first) {
        return None;
    }
    let kana = |c| matches!(c, 'ぁ'..='ヿ');
    let tail = &r[3..];
    if tail.starts_with("から") || tail.starts_with("まで") {
        return Some(3);
    }
    if left
        .chars()
        .rev()
        .take(48)
        .chain(r.chars().take(48))
        .any(kana)
    {
        return None;
    }
    let mut end = 3;
    let mut last = first;
    for (mark, next, limit) in [('年', '月', 12), ('月', '日', 31)] {
        if last != mark {
            continue;
        }
        let rest = &r[end..];
        let n = rest.bytes().take(2).take_while(u8::is_ascii_digit).count();
        if n == 0 {
            break;
        }
        if !rest[n..].starts_with(next) || !(1..=limit).contains(&rest[..n].parse::<u8>().ok()?) {
            return None;
        }
        last = next;
        end += n + 3;
    }
    let rest = &r[end..];
    if rest.starts_with([
        '夜', '晚', '上', '中', '下', '初', '末', '間', '度', '級', '份', '代', '人', '總', '美',
        '第',
    ]) || rest.starts_with(char::is_numeric)
    {
        return None;
    }
    // Year followed by an arbitrary noun is often part of a longer compound.
    if rest.starts_with(['-', '–', '—', '至', '~', '～']) {
        return None;
    }
    let year_boundary = "，。）、：；在於由被是為有開始成立後時和及起至將才已他該她就因與到又出版進加入改建設發遷獲新當的";
    if last == '年' && !rest.starts_with(|c| year_boundary.contains(c)) {
        return None;
    }
    // Require context for bare Han titles that also occur in Japanese.
    if !left
        .chars()
        .rev()
        .take(48)
        .chain(rest.chars().take(48))
        .any(|c| "的了在與於是後為其被有和至從將該及由當個也並這到他以她".contains(c))
        && !rest.starts_with(['，', '。', '、', '）'])
        && !rest.is_empty()
    {
        return None;
    }
    Some(end)
}

fn extended(left: &str, right: &str, digits: usize, b: usize) -> Option<(usize, usize)> {
    let r = right.trim_start();
    let i = b + right.len() - r.len();
    let prev = left.trim_end();
    let before = prev.rsplit(|c| !word(c)).next().unwrap_or("");
    let head = |w: &str| Some((prev.len() - w.len(), prev.len()));
    let next = |n| Some((i, i + n));
    let spaced = r.len() != right.len();
    if !spaced {
        if let Some(end) = calendar(left, r) {
            return Some((i + end - 3, i + end));
        }
        for w in [
            "年間", "世紀", "世", "回", "名", "円", "次", "天", "米", "號", "階", "分", "位", "つ",
        ] {
            if let Some(tail) = r.strip_prefix(w) {
                if tail.is_empty()
                    || tail.starts_with(|c: char| "はをにとのがで、。，）」".contains(c))
                {
                    return next(w.len());
                }
            }
        }
    }
    if left.len() != prev.len() {
        if before == "يوم"
            && digits <= 2
            && right
                .strip_prefix('/')
                .is_some_and(|x| x.starts_with(char::is_numeric))
        {
            return head(before);
        }
        if digits <= 2
            && [
                "ครั้งที่",
                "บทที่",
                "ตอนที่",
                "อันดับที่",
                "ลำดับที่",
                "หน้าที่",
                "ฤดูกาลที่",
                "ข้อที่",
                "รุ่นที่",
            ]
            .iter()
            .any(|m| prev.ends_with(m))
            && !right.starts_with(['-', '–', '/'])
        {
            return head("ที่");
        }
        if digits == 4
            && prev.ends_with("ปี")
            && !prev.ends_with(" ปี")
            && !right.starts_with(['-', '–', '/'])
        {
            return head("ปี");
        }
        if !right.starts_with(['-', '–', '/'])
            && !right
                .strip_prefix([',', '.'])
                .is_some_and(|x| x.starts_with(char::is_numeric))
        {
            if (digits <= 2 && listed("dia anos", before))
                || (digits == 4 && listed("vuodesta vuodelta vuoteen", before))
                || listed("نسبة قيمة يومي", before)
            {
                return head(before);
            }
            for currency in ["US$", "CR$", "R$"] {
                if prev
                    .strip_suffix(currency)
                    .is_some_and(|s| !s.ends_with(word))
                {
                    return head(currency);
                }
            }
        }
    }
    if let Some(rest) = r.strip_prefix('%') {
        // Inflected percent signs and multi-token ranges have unstable heads.
        let ambiguous = |c| {
            matches!(c,
            '가'..='힣'|'\u{600}'..='\u{6ff}'|'\u{1ea0}'..='\u{1ef9}'|'一'..='鿿'|'ก'..='๛')
        };
        if !rest.starts_with(word)
            && !rest.starts_with([':', '-', '–', '/'])
            && !left
                .chars()
                .rev()
                .take(40)
                .chain(rest.chars().take(30))
                .any(ambiguous)
            && !listed("более менее около до почти свыше bis und под", before)
        {
            return next(1);
        }
    }
    if !spaced || left.ends_with(word) {
        return None;
    }
    let end = r.find(|c| !word(c)).unwrap_or(r.len());
    let w = &r[..end];
    let rest = &r[end..];
    if rest.starts_with(['-', '/', ':']) || rest.starts_with(char::is_numeric) {
        return None;
    }
    if rest.trim_start().starts_with(char::is_numeric) || rest.starts_with(" -") {
        return None;
    }
    if digits > 3 {
        if digits <= 6 && basic(w) && !listed("year day unit år kr", w) {
            return next(end);
        }
        return None;
    }
    if digits <= 2
        && listed(
            "Ocak Şubat Mart Nisan Mayıs Haziran Temmuz Ağustos Eylül Ekim Kasım Aralık",
            w,
        )
        && !rest.starts_with(['’', '\''])
    {
        return next(end);
    }
    if rest.starts_with('.') && listed("किमी मिमी kg cm mm", w) {
        return None;
    }
    if listed("миллионов миллион миллиона миллиард миллиардов", before)
    {
        return None;
    }
    extra_head(w).then_some((i, i + end))
}

// Exact matches compile to length dispatch, keeping misses independent of list order.
fn extra_head(w: &str) -> bool {
    matches!(
        w,
        "Betriebe"
            | "Byte"
            | "Einwohnern"
            | "Fahrer"
            | "Jahren"
            | "Länder"
            | "Minuten"
            | "Mitglieder"
            | "Monaten"
            | "PS"
            | "Plätze"
            | "Punkte"
            | "Punkten"
            | "Quadratkilometer"
            | "Quadratkilometern"
            | "Schüler"
            | "Sekunden"
            | "Spiele"
            | "Stimmen"
            | "Stunden"
            | "Tagen"
            | "Tore"
            | "Toren"
            | "Uhr"
            | "Wochen"
            | "adults"
            | "alumnos"
            | "anggota"
            | "annosta"
            | "années"
            | "apples"
            | "arbetsplatser"
            | "articles"
            | "artiklan"
            | "artiklassa"
            | "asteessa"
            | "bagian"
            | "blocks"
            | "bottles"
            | "bytes"
            | "casos"
            | "centímetros"
            | "chansons"
            | "children"
            | "circonscriptions"
            | "ciudades"
            | "cm"
            | "communes"
            | "companies"
            | "countries"
            | "customers"
            | "dagars"
            | "decibel"
            | "degrees"
            | "demet"
            | "desa"
            | "diputados"
            | "dl"
            | "dollars"
            | "défaites"
            | "dólares"
            | "employees"
            | "escaños"
            | "espèces"
            | "euros"
            | "expositores"
            | "famílias"
            | "feridos"
            | "files"
            | "fois"
            | "francos"
            | "frogs"
            | "gallon"
            | "gallons"
            | "gol"
            | "golle"
            | "golos"
            | "gram"
            | "gulden"
            | "gånger"
            | "h"
            | "habitantes"
            | "hectáreas"
            | "hour"
            | "ilde"
            | "inches"
            | "invandrare"
            | "jiwa"
            | "jugadores"
            | "kasus"
            | "kg"
            | "kilometrin"
            | "kilometriä"
            | "kişilik"
            | "km"
            | "kohdan"
            | "kohdassa"
            | "kohta"
            | "kpl"
            | "kutu"
            | "lasta"
            | "ledamöter"
            | "liter"
            | "litre"
            | "livres"
            | "lägenheter"
            | "maassa"
            | "matkustajaa"
            | "megavatios"
            | "megawatts"
            | "meses"
            | "messages"
            | "meter"
            | "metrillä"
            | "metrin"
            | "metriä"
            | "metros"
            | "mg"
            | "miembros"
            | "miles"
            | "millones"
            | "milímetros"
            | "min"
            | "minutos"
            | "minuuttia"
            | "ml"
            | "mm"
            | "month"
            | "mortes"
            | "mortos"
            | "músicos"
            | "nanosegundos"
            | "navires"
            | "negara"
            | "nights"
            | "niños"
            | "orders"
            | "pages"
            | "paroisses"
            | "passengers"
            | "pays"
            | "países"
            | "pelajar"
            | "peniques"
            | "percent"
            | "personas"
            | "personer"
            | "pesawat"
            | "pesetas"
            | "pieds"
            | "pintu"
            | "pisos"
            | "places"
            | "plazas"
            | "poin"
            | "pounds"
            | "presos"
            | "prosentin"
            | "prosenttiin"
            | "puan"
            | "pés"
            | "rebonds"
            | "records"
            | "requests"
            | "results"
            | "ribu"
            | "régions"
            | "secondes"
            | "seconds"
            | "segundos"
            | "sekolah"
            | "senesinde"
            | "sièges"
            | "states"
            | "students"
            | "tahun"
            | "tentara"
            | "tickets"
            | "timmar"
            | "tingkat"
            | "tipos"
            | "tokens"
            | "toneladas"
            | "tonnes"
            | "trabajadores"
            | "tripulantes"
            | "triunfos"
            | "tätorter"
            | "users"
            | "veckor"
            | "victoires"
            | "victorias"
            | "villes"
            | "visitors"
            | "votes"
            | "votos"
            | "week"
            | "yıldır"
            | "équipes"
            | "étoiles"
            | "étudiants"
            | "öre"
            | "дней"
            | "жителей"
            | "км"
            | "компаний"
            | "машин"
            | "мест"
            | "месяцев"
            | "миллиарда"
            | "миллионов"
            | "мкг"
            | "процента"
            | "раз"
            | "раза"
            | "руб"
            | "сантиметров"
            | "сек"
            | "сотрудников"
            | "стран"
            | "тысяч"
            | "тысячи"
            | "участников"
            | "часа"
            | "अंक"
            | "एकड़"
            | "एमएम"
            | "किमी"
            | "किलो"
            | "किलोग्राम"
            | "गेंदों"
            | "घंटे"
            | "जिलों"
            | "टन"
            | "डॉलर"
            | "दिन"
            | "दिनों"
            | "पैकेट"
            | "प्रतिशत"
            | "फ़ीसदी"
            | "बच्चे"
            | "बार"
            | "महीनों"
            | "मामले"
            | "मिमी"
            | "मेगावाट"
            | "रन"
            | "रनों"
            | "वर्षो"
            | "विधायकों"
            | "सालों"
            | "सीटें"
    )
}
