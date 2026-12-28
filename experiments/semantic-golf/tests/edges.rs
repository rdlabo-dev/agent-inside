fn edges(s: &str) -> Vec<(String, &str, &str)> {
    let mut found = vec![];
    semantic_golf::parse(s, 14, &mut |kind, a, b, c, d| {
        if kind != "number" {
            found.push((kind.to_owned(), &s[a..b], &s[c..d]))
        }
    });
    found
}
#[test]
fn attachment() {
    let result = edges("🐸17匹のかえると3羽の鳥");
    assert_eq!(result.len(), 4);
    assert_eq!(result[1], ("quantity".into(), "17", "かえる"));
    assert_eq!(result[3], ("quantity".into(), "3", "鳥"));
    assert_eq!(edges("１７ frogs")[0], ("quantity".into(), "１７", "frogs"));
    assert_eq!(edges("長さ：١٢٠cm").len(), 2);
    assert!(edges("Order #17 frogs").is_empty());
    assert!(edges("3.14 kg").is_empty());
    assert_eq!(edges("5000円以下")[1], ("max".into(), "以下", "5000"));
    assert_eq!(
        edges("Total length of the product in centimeters")[1],
        ("of".into(), "the product", "length")
    );
}
#[test]
fn no_invented_links() {
    for s in [
        "",
        "cancel nothing",
        "🦀 :::",
        "1",
        "未定",
        "if available",
        "foo of  in cm",
    ] {
        assert!(edges(s).is_empty());
    }
}

fn quantities(s: &str) -> Vec<(&str, &str)> {
    links(s, 18)
}

fn links(s: &str, stage: u8) -> Vec<(&str, &str)> {
    let mut pairs = vec![];
    semantic_golf::parse(s, stage, &mut |k, a, b, c, d| {
        if k == "quantity" {
            pairs.push((&s[a..b], &s[c..d]))
        }
    });
    pairs
}

#[test]
fn mixed_scripts_and_reverse_attachment() {
    for (s, n, target) in [
        ("17匹のかえる", "17", "かえる"),
        ("17 frogs", "17", "frogs"),
        ("3只青蛙", "3", "青蛙"),
        ("عام 1998", "1998", "عام"),
        ("พ.ศ. 2543 แล้ว", "2543", "พ.ศ."),
        ("vuonna 2003", "2003", "vuonna"),
        ("4 Jahre", "4", "Jahre"),
        ("8 ans", "8", "ans"),
        ("2 años", "2", "años"),
        ("7 dias", "7", "dias"),
        ("८ लोग", "८", "लोग"),
        ("10 лет", "10", "лет"),
        ("3 adet", "3", "adet"),
        ("5 giờ", "5", "giờ"),
        ("tahun 2015", "2015", "tahun"),
        ("4 dagar", "4", "dagar"),
        ("매출 10% 증가", "10", "%"),
    ] {
        assert_eq!(quantities(s), [(n, target)], "{s}");
        assert_eq!(links(s, 19), [(n, target)], "{s}");
    }
    assert_eq!(
        quantities("2019年2月1日に 3 guests"),
        [("1", "日"), ("3", "guests")]
    );
}

#[test]
fn suppress_partial_and_ambiguous_values() {
    for s in [
        "#17 guests",
        "5 - 8 years",
        "15 bis 30 Jahre",
        "12.5 years",
        "3,000 people",
        "5 km2",
        "25%인",
        "6 months-old",
        "14億円",
        "2025年度",
    ] {
        assert!(quantities(s).is_empty(), "{s}");
        assert!(links(s, 19).is_empty(), "{s}");
    }
}

#[test]
fn joined_calendar_heads() {
    assert_eq!(
        links("他在2023年12月31日出發", 19),
        [("2023", "日"), ("12", "日"), ("31", "日")]
    );
    assert_eq!(links("2023年12月31日に出発", 19), [("31", "日")]);
    assert_eq!(links("於1998年2月，", 19), [("1998", "月"), ("2", "月")]);
    assert!(!links("於1998年13月，", 19)
        .iter()
        .any(|(n, _)| *n == "1998"));
}

#[test]
fn extended_heads_and_non_quantities() {
    for (s, n, w) in [
        ("💵 US$ 40", "40", "US$"),
        ("pay $35", "35", "$"),
        ("ลดครั้งที่ 3", "3", "ที่"),
        ("yhteensä 8 kilometriä", "8", "kilometriä"),
        ("costs down 25%", "25", "%"),
        ("१२ दिन", "१२", "दिन"),
        ("يوم 23/4", "23", "يوم"),
        ("12 месяцев", "12", "месяцев"),
        ("99 tokens", "99", "tokens"),
        ("2 kg", "2", "kg"),
        ("6つの箱", "6", "つ"),
    ] {
        assert_eq!(links(s, 19), [(n, w)], "{s}")
    }
    for s in [
        "$7 million",
        "$1.25",
        "$3,500",
        "10 mil pessoas",
        "10–15 km",
        "15 %:n",
        "3 kg/m",
        "第3回",
        "2,3 km",
        "1.2%",
        "15–20%",
    ] {
        assert!(links(s, 19).is_empty(), "{s}");
    }
}

#[test]
fn competing_heads() {
    assert_eq!(
        links("den 6 juli 2024", 20),
        [("6", "juli"), ("2024", "juli")]
    );
    assert_eq!(
        links("動画を2本と書籍を3冊の予定", 20),
        [("2", "本"), ("3", "冊")]
    );
    assert_eq!(links("25 m entfernt", 20), [("25", "m")]);
    assert_eq!(links("17匹のかえる", 20), [("17", "かえる")]);
    for s in [
        "le 6 mars 2024",
        "just 3 kg",
        "≥ 4 kg",
        "20 %:n",
        "3 m/s",
        "around 20 days",
        "2,000 files",
    ] {
        assert!(links(s, 20).is_empty(), "{s}");
    }
}

#[test]
fn nested_confidence_thresholds() {
    // Each level uses identical spans. Tightening it can only remove links.
    for (s, n, w, last) in [
        ("🐸17匹のかえる", "17", "かえる", 23),
        ("150 MHz", "150", "MHz", 23),
        ("6 guests", "6", "guests", 23),
        ("42 Prozent", "42", "Prozent", 23),
        ("8 개월", "8", "개월", 22),
        ("£18", "18", "£", 22),
        ("40 MBit/s", "40", "MBit/s", 22),
        ("12%", "12", "%", 22),
        ("3 adet", "3", "adet", 21),
        ("dia 12", "12", "dia", 21),
        ("$25", "25", "$", 21),
        ("1, 25 MHz", "25", "MHz", 21),
        ("£8 guests", "8", "£", 21),
    ] {
        for stage in 21..=23 {
            let want = if stage <= last { vec![(n, w)] } else { vec![] };
            assert_eq!(links(s, stage), want, "{s} at {stage}");
        }
    }
    assert_eq!(links("他在2023年12月31日出發", 22), [("31", "日")]);
    for s in [
        "5 MHz/s",
        "5 MHz2",
        "5 GHz-CPU",
        "2.5 MHz",
        "15–20 MHz",
        "£12 000",
        "5月36日",
        "2025年13月",
        "£7 million",
        "1,200 GB",
        "1 / 2 MHz",
        "10 MB/s²",
        "3, 5 MHz",
    ] {
        assert!(links(s, 22).is_empty(), "{s}");
    }
}

#[test]
fn abstention_preserves_unit_and_value() {
    let s = "Weight: 12 kg";
    let mut found = vec![];
    semantic_golf::parse(s, 22, &mut |k, a, b, c, d| {
        found.push((k.to_owned(), &s[a..b], &s[c..d]))
    });
    assert!(found.contains(&("unit".into(), "kg", "12")));
    assert!(found.contains(&("value".into(), "12", "Weight")));
    assert!(links(s, 22).is_empty());
}
