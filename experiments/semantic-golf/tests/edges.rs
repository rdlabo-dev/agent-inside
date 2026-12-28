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
