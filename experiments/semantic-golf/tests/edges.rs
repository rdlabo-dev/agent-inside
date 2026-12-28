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
    let mut pairs = vec![];
    semantic_golf::parse(s, 18, &mut |k, a, b, c, d| {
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
    }
}
