use quantity_evidence::{Measurement::*, Relation::*, compare, convert};

#[test]
fn a_capped_reading_is_a_lower_bound() {
    let reading = [AtLeast("240", "cm")];
    assert_eq!(compare(&reading, Ge, "2.4", "m"), Some(true));
    assert_eq!(compare(&reading, Gt, "2.4", "m"), None);
    assert_eq!(compare(&reading, Lt, "2.4", "m"), Some(false));
    assert_eq!(convert(&reading, "m"), None);

    let possible_rounding = [AtLeast("240", "cm"), AtLeast("239.5", "cm")];
    assert_eq!(compare(&possible_rounding, Ge, "2.4", "m"), None);
    assert_eq!(compare(&possible_rounding, Ge, "2.39", "m"), Some(true));
}

#[test]
fn equality_can_hold_inside_an_interval() {
    let range = [Between("230", "250", "cm")];
    assert_eq!(compare(&range, Eq, "2.4", "m"), None);
    assert_eq!(compare(&range, Ne, "2.4", "m"), None);
    assert_eq!(compare(&range, Le, "250", "cm"), Some(true));
    assert_eq!(compare(&range, Eq, "2.6", "m"), Some(false));
    assert_eq!(convert(&range, "m"), None);
}

#[test]
fn every_possible_reading_must_support_the_same_claim() {
    let equivalent = [Exact("1.20", "m"), Between("120", "120.0", "cm")];
    assert_eq!(convert(&equivalent, "mm").as_deref(), Some("1200"));
    let disagree = [Exact("120", "mm"), Exact("120", "cm")];
    assert_eq!(compare(&disagree, Gt, "1", "m"), None);
    assert_eq!(convert(&disagree, "m"), None);
    assert_eq!(compare(&disagree, Gt, "10", "cm"), Some(true));
    assert_eq!(compare(&[], Ge, "0", "cm"), None);
    assert_eq!(convert(&[], "cm"), None);
    for invalid in [
        Unknown,
        Exact("1", "g"),
        Between("2", "1", "m"),
        Exact("1", "unknown"),
    ] {
        let input = [Exact("1", "m"), invalid];
        assert_eq!(compare(&input, Eq, "1", "m"), None);
        assert_eq!(convert(&input, "m"), None);
    }
}

#[test]
fn no_inference_rounding_or_float_coercion() {
    assert_eq!(convert(&[Exact("45", "s")], "min").as_deref(), Some("0.75"));
    assert_eq!(convert(&[Exact("1", "s")], "min"), None);
    assert_eq!(compare(&[Exact("1", "s")], Lt, "0.02", "min"), Some(true));
    assert_eq!(convert(&[Exact("0.000", "kg")], "g").as_deref(), Some("0"));
    assert_eq!(
        compare(
            &[Exact("9007199254740993", "mm")],
            Gt,
            "9007199254740992",
            "mm"
        ),
        Some(true)
    );
    for invalid in [
        "",
        "01",
        "-1",
        "+1",
        "1.",
        ".5",
        "1,000",
        "1e3",
        "1.2.0",
        "340282366920938463463374607431768211456",
    ] {
        assert_eq!(convert(&[Exact(invalid, "cm")], "m"), None);
    }
}
