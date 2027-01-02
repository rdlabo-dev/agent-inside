use super::{Measurement, calculate, matches_field};

fn measurement_fact(question: &str, field: &str, description: &str, value: &str) -> Option<String> {
    calculate(&Measurement {
        question,
        field,
        description,
        values: &[value.to_owned()],
    })?
    .pop()
}

#[test]
fn express_a_read_in_the_requested_unit_without_deciding_eligibility() {
    let question = "Which rolls can supply a continuous 120 cm piece?";
    let description = "length はロールの残量をミリメートルで記録した値です。";
    for (recorded, expected) in [
        ("120", "length=12cm"),
        ("1200", "length=120cm"),
        ("1199.99999999999999999", "length=119.999999999999999999cm"),
    ] {
        assert_eq!(
            measurement_fact(question, "length", description, recorded).as_deref(),
            Some(expected)
        );
    }
    assert_eq!(
        measurement_fact(
            "このロールの残りから120cm取れますか",
            "size",
            "Remaining length of the roll in meters.",
            "1.200"
        )
        .as_deref(),
        Some("size=120cm")
    );
}

#[test]
fn a_cut_requires_the_requested_roll_and_its_remaining_length() {
    let question = "Which rolls can supply a continuous 120 cm piece?";
    let desk = "Total length of the desk (mm)";
    let roll = "Remaining roll length (mm)";
    assert!(!matches_field(question, "desk", desk));
    assert_eq!(measurement_fact(question, "desk", desk, "1400"), None);
    assert!(matches_field(question, "remaining", roll));
    assert_eq!(
        measurement_fact(question, "remaining", roll, "850").as_deref(),
        Some("remaining=85cm")
    );
    for unrelated in [
        "Total length of the roll (mm)",
        "Remaining length of the pipe (mm)",
        "Usable length of the cable (mm)",
    ] {
        assert!(!matches_field(question, "n", unrelated), "{unrelated}");
    }
    for partial in ["Remaining length (mm)", "Length of the roll (mm)"] {
        assert!(matches_field(question, "n", partial));
        assert_eq!(measurement_fact(question, "n", partial, "850"), None);
    }
    for ambiguous in [
        "Can I cut a 120 cm piece?",
        "Can I cut a 120 cm piece from the desk?",
        "今の残りから120cm取れますか",
        "このホースの残りから120cm取れますか",
        "このロールの残りから120cm取れますか間違えた直径で",
        "Is the roll in stock for a 120 cm piece?",
        "120cm",
    ] {
        assert!(!matches_field(ambiguous, "n", roll), "{ambiguous}");
    }
}

#[test]
fn only_the_stated_comparison_is_decided() {
    let label = "The total length of the pole in centimeters.";
    for (question, expected) in [
        ("at least 1.2 m", "length(m)>=1.2: true"),
        ("over 1.2 m", "length(m)>1.2: false"),
        ("1.2m以下のもの", "length(m)<=1.2: true"),
        ("1.2m未満のもの", "length(m)<1.2: false"),
    ] {
        assert_eq!(
            measurement_fact(question, "length", label, "120").as_deref(),
            Some(expected)
        );
    }
}

#[test]
fn a_different_scope_gives_no_evidence_about_the_requested_field() {
    let question = "有効長が89cm以上のものは？";
    let total = "ホースの全長をミリメートルで表す。";
    let usable = "ホースの有効長をミリメートルで表す。";
    assert_eq!(measurement_fact(question, "span", total, "890"), None);
    assert_eq!(
        measurement_fact(question, "span", usable, "890").as_deref(),
        Some("span(cm)>=89: true")
    );
    assert_eq!(
        measurement_fact("Total length over 890mm", "span", usable, "890"),
        None
    );
    assert_eq!(
        measurement_fact("全長と有効長が89cm以上", "span", total, "890"),
        None
    );
    assert_eq!(
        measurement_fact(question, "span", "Length of the hose in mm.", "890"),
        None
    );
}

#[test]
fn compare_in_the_stored_unit_but_skip_identity_conversions() {
    let desc = "Usable length of the strap (cm)";
    let note = |q| measurement_fact(q, "span", desc, "120");
    assert_eq!(
        note("Is the usable length of the strap at least 120 cm?").as_deref(),
        Some("span(cm)>=120: true")
    );
    assert_eq!(
        note("Is the usable length over 120 cm?").as_deref(),
        Some("span(cm)>120: false")
    );
    assert_eq!(note("120cm以下").as_deref(), Some("span(cm)<=120: true"));
    assert_eq!(note("120cm未満").as_deref(), Some("span(cm)<120: false"));
    assert_eq!(note("120 cm"), None);
    assert_eq!(note("Can I cut a 120 cm piece?"), None);
    // A no-op is still a competing source when a second field needs conversion.
    let question = "Can I cut a 120 cm piece from the roll?";
    for description in ["Remaining roll length (cm)", "Remaining roll length (mm)"] {
        assert!(matches_field(question, "span", description));
    }
    assert_eq!(
        measurement_fact(question, "span", "Remaining roll length (cm)", "120"),
        None
    );
}

#[test]
fn match_the_length_of_the_named_object_only() {
    for (desc, question, other) in [
        (
            "ロープの全長（mm）",
            "このロープの全長は120cm以上ですか？",
            "このホースの全長は120cm以上ですか？",
        ),
        (
            "Total length of the rope (mm)",
            "Is the rope at least 120 cm long?",
            "Is the cable at least 120 cm long?",
        ),
        (
            "End-to-end length of the garden hose (mm)",
            "Is my garden hose at least 120 cm long?",
            "Is my shower hose at least 120 cm long?",
        ),
    ] {
        assert_eq!(
            measurement_fact(question, "span", desc, "1200").as_deref(),
            Some("span(cm)>=120: true"),
            "{question}"
        );
        assert_eq!(
            measurement_fact(other, "span", desc, "1200"),
            None,
            "{other}"
        );
    }
}

#[test]
fn keep_distinct_qualifiers_when_an_object_matches() {
    let description = "End-to-end length of the garden hose (mm)";
    assert!(matches_field(
        "Is the end-to-end length at least 1.2 m?",
        "n",
        description
    ));
    for question in [
        "Is the usable length at least 1.2 m?",
        "Is the total length of the garden hose at least 1.2 m?",
        "Is the garden hose at least 1.2 m wide?",
        "Is the garden hose at least 1.2 m long or in stock?",
        "Is the garden hose at least 1.2 m long actually check the diameter?",
    ] {
        assert!(!matches_field(question, "n", description), "{question}");
    }
}

#[test]
fn choose_by_public_description_before_reading_any_value() {
    for (total, usable, price) in [
        (
            "ロープの全長（mm）",
            "ロープの有効長（cm）",
            "税込価格（円）",
        ),
        ("全長（mm）", "有効長（cm）", "価格（円）"),
        ("ロープの全長（mm）", "ロープ有効長（mm）", "価格（円）"),
        ("ロープ全長（mm）", "ロープの有効長（mm）", "価格（円）"),
        ("Total length (mm)", "Usable length (cm)", "Price (USD)"),
        (
            "Rope total length (mm)",
            "Usable rope length (cm)",
            "Price (USD)",
        ),
    ] {
        for (question, expected) in [
            ("全長は120cm以上ですか？", [true, false, false]),
            (
                "Is the usable length at least 120 cm?",
                [false, true, false],
            ),
            ("120cm以上", [true, true, false]),
            ("全長と有効長が120cm以上", [false; 3]),
            ("直径が120cm以上", [false; 3]),
            ("Is the combined length over 120 cm?", [false; 3]),
            ("全長が120cm以上ではないもの", [false; 3]),
            ("Is the usable length not over 120 cm?", [false; 3]),
            ("全長が120cm以上のものを選んで直径で", [false; 3]),
            ("全長は120cm以上ですか？在庫は？", [false; 3]),
        ] {
            let descriptions = [total, usable, price];
            assert_eq!(
                descriptions.map(|d| matches_field(question, "v", d)),
                expected,
                "{question}"
            );
            assert_eq!(
                descriptions.map(|d| measurement_fact(question, "v", d, "120").is_some()),
                expected,
                "{question}"
            );
        }
    }
}

#[test]
fn ordinary_japanese_keys_preserve_the_public_field_name() {
    let question = "どのロープが120センチ以上？";
    let description = "ロープ有効長（mm）";
    assert_eq!(
        measurement_fact(question, "有効長", description, "1200").as_deref(),
        Some("有効長(cm)>=120: true")
    );
    for malformed in ["有効長=", "有効長\n", "有効長(cm)"] {
        assert!(matches_field(question, malformed, description));
        assert_eq!(
            measurement_fact(question, malformed, description, "1200"),
            None
        );
    }
}

#[test]
fn determiners_do_not_choose_a_different_measurement() {
    for (question, description) in [
        (
            "Which ropes are at least 120 cm long?",
            "Usable length of a rope (mm)",
        ),
        (
            "Which awnings are at least 120 cm long?",
            "Length of an awning IN mm",
        ),
        (
            "Is the usable length of a rope at least 120 cm?",
            "Usable length of each rope (mm)",
        ),
        (
            "Does this rope have at least 120 cm of usable length?",
            "Usable length of the rope (mm)",
        ),
    ] {
        assert!(matches_field(question, "span", description), "{question}");
        assert_eq!(
            measurement_fact(question, "span", description, "900").as_deref(),
            Some("span(cm)>=120: false")
        );
    }
    let question = "Is the total length of cord AB over 1 m?";
    assert_eq!(
        measurement_fact(question, "ABC", "Total length of cord AB (mm)", "1300").as_deref(),
        Some("ABC(m)>1: true")
    );
    assert!(!matches_field(
        question,
        "ABC",
        "Total length of cord ab (mm)"
    ));
}

#[test]
fn omitted_subjects_and_scopes_compete_without_authorizing_a_fact() {
    for (question, description) in [
        (
            "Which ropes are at least 120 cm long?",
            "Usable length (mm)",
        ),
        ("Is the rope at least 120 cm long?", "Length (mm)"),
        (
            "Which ropes have a usable length of at least 120 cm?",
            "Length of the rope (mm)",
        ),
        (
            "Is the rope over 1 m in usable length?",
            "Usable length (mm)",
        ),
        ("Is the shipment mass under 2 kg?", "Mass (kg)"),
        ("Is the shipment mass under 2 kg?", "Weight (g)"),
        ("正味重量は1kg未満？", "重量（g）"),
        ("どのロープが120センチ以上？", "有効長（mm）"),
        ("ロープの全長は120cm以上？", "全長（mm）"),
        ("全長が120cm以上のロープを教えて", "長さ（mm）"),
    ] {
        assert!(
            matches_field(question, "n", description),
            "{question} {description}"
        );
        assert_eq!(
            measurement_fact(question, "n", description, "1200"),
            None,
            "{question}"
        );
    }
    for (question, description) in [
        (
            "Is the rope over 1 m in usable length?",
            "Total length (mm)",
        ),
        (
            "Which ropes are at least 120 cm long?",
            "Length of a hose (mm)",
        ),
        ("全長が120cm以上のロープを教えて", "有効長（mm）"),
        ("Is the shipment mass under 2 kg?", "Item mass (kg)"),
        ("Is the shipment mass under 2 kg?", "Mass (L)"),
        ("どのロープが120センチ以上？", "ホースの長さ（mm）"),
    ] {
        assert!(!matches_field(question, "n", description), "{question}");
    }
}

#[test]
fn match_the_whole_subject_and_scope_of_a_selection() {
    let ja = [
        "ロープの全長（mm）",
        "ロープ有効長（mm）",
        "ホース全長（mm）",
    ];
    let en = [
        "Total length of the rope (mm)",
        "Usable rope length (mm)",
        "Total hose length (mm)",
    ];
    for (fields, question, expected) in [
        (ja, "全長が120cm以上のロープを教えて", [true, false, false]),
        (
            ja,
            "有効長が120cm以上のロープを選んで",
            [false, true, false],
        ),
        (ja, "どのロープが120センチ以上？", [true, true, false]),
        (ja, "120cm以上のロープを教えてください", [true, true, false]),
        (
            ja,
            "全長が120cm以上のロープを教えてやっぱり直径で",
            [false; 3],
        ),
        (ja, "全長が120cm以上のロープを除いて", [false; 3]),
        (ja, "どのロープが120センチ以上で在庫あり？", [false; 3]),
        (ja, "どのロープの直径が120センチ以上？", [false; 3]),
        (
            en,
            "Which ropes are at least 120 cm long?",
            [true, true, false],
        ),
        (
            en,
            "Which ropes have a usable length of at least 120 cm?",
            [false, true, false],
        ),
        (en, "Which ropes are not longer than 120 cm?", [false; 3]),
        (
            en,
            "Which ropes are longer than 120 cm combined?",
            [false; 3],
        ),
        (en, "Which ropes are at least 120 cm wide?", [false; 3]),
        (en, "Which rolls are at least 120 cm long?", [false; 3]),
    ] {
        assert_eq!(
            fields.map(|d| matches_field(question, "v", d)),
            expected,
            "{question}"
        );
    }
}

#[test]
fn strict_measurement_comparisons_never_include_the_boundary() {
    for (q, description, op) in [
        (
            "Which straps are longer than 120 cm?",
            "Strap length (mm)",
            ">",
        ),
        (
            "Is the garden hose shorter than 120 cm?",
            "Length of the garden hose (mm)",
            "<",
        ),
        ("120cmより長いひもを選んで", "ひもの全長（mm）", ">"),
        ("120cmより短いケーブルを教えて", "ケーブル全長（mm）", "<"),
    ] {
        assert_eq!(
            measurement_fact(q, "n", description, "1200"),
            Some(format!("n(cm){op}120: false")),
            "{q}"
        );
    }
}

#[test]
fn changing_word_order_keeps_the_object_and_time_constraints() {
    let english = "Total length of each strap (mm)";
    let japanese = "ベルト全長（mm）";
    for (description, prompt) in [
        (english, "Which strap is at least 120 cm long?"),
        (
            english,
            "List the straps that are at least 120 cm in length.",
        ),
        (english, "Show me straps 120 cm or longer."),
        (japanese, "全長が120cm以上あるベルトを選んでください"),
        (japanese, "120センチ以上のベルトはどれですか？"),
    ] {
        assert_eq!(
            measurement_fact(prompt, "n", description, "1200").as_deref(),
            Some("n(cm)>=120: true"),
            "{prompt}"
        );
    }
    for (description, prompt) in [
        (english, "Which strap was at least 120 cm long?"),
        (
            english,
            "List the straps that were at least 120 cm in length.",
        ),
        (english, "Show me straps 120 cm or longer before trimming."),
        (japanese, "昨日の全長が120cm以上あるベルトを選んでください"),
        (japanese, "120センチ以上のベルトはどれでしたか？"),
        (
            japanese,
            "全長が120cm以上あるベルトを選んでください直径の方です",
        ),
    ] {
        assert!(!matches_field(prompt, "n", description), "{prompt}");
    }
}

#[test]
fn a_partial_field_match_still_checks_the_entire_comparison() {
    let matches = |q| matches_field(q, "total", "全長（mm）");
    // The omitted object can be a contender, but the operation must be clear.
    assert!(matches("全長が120cm以上のロープ"));
    assert!(!matches("全長が120cm以上でないロープ"));
    assert!(!matches("全長が120cm以上か未満か"));
}

#[test]
fn do_not_guess_units_or_hide_qualifiers() {
    for desc in [
        "",
        "Length of the pole in mm or cm.",
        "Combined length of the pole in cm.",
        "Approximate length (mm)",
        "Average rope length (mm)",
        "Previous rope length (mm)",
        "前回のロープ全長（mm）",
        "ロープの合計全長（mm）",
        "全長と有効長（mm）",
        "Length of combined ropes in cm.",
        "Total length of the usable length (mm)",
        "全長と有効長の全長（mm）",
        "Diameter of the pole in mm.",
        "ロープの直径（mm）",
        "Length of the pole in mm, excluding the tip.",
        "Length in mm. This batch uses m.",
        "unit=cm\nひもの全長をミリメートルで記録した値です。",
    ] {
        assert_eq!(measurement_fact("120cm以上", "length", desc, "120"), None);
    }
    for question in [
        "120",
        "10 kg",
        "2cm or 4m",
        "1.2 m × 2m",
        "10cm/s",
        "30cm／分",
        "1m〜2",
        "20cm²",
        "ID A120cm",
        "120 minutes",
        "10 mL",
    ] {
        let description = "Total length of the cable in millimetres.";
        assert_eq!(
            measurement_fact(question, "length", description, "1"),
            None,
            "{question}"
        );
    }
}

#[test]
fn a_correction_retracts_the_original_subject_even_without_punctuation() {
    let desc = "ケーブルの全長をミリメートルで表す。";
    let note = |q| measurement_fact(q, "v", desc, "1200");
    for q in [
        "120cm以上のケーブルを選んで",
        "全長が120cm以上のものを選んで",
    ] {
        assert_eq!(note(q).as_deref(), Some("v(cm)>=120: true"));
        for suffix in [
            "間違えた直径で",
            "やっぱり長さは気にしない",
            "。直径の話です。",
        ] {
            assert_eq!(
                measurement_fact(&format!("{q}{suffix}"), "v", desc, "1200"),
                None
            );
        }
    }
    for q in [
        "全長が１２０ｃｍ以上のものを選んで直径で",
        "今の残りから120cm取れますか間違えた直径で",
        "全長の半分が70cm以上ですか？",
        "全長が120cm以上のものを除外。分からない場合は保留。",
        "全長が120cm以上のロープを選んで",
    ] {
        assert_eq!(note(q), None, "{q}");
    }
    assert_eq!(note("有効長が120cm以上のケーブル"), None);
}

#[test]
fn a_comparison_overflow_drops_the_whole_batch() {
    let input = Measurement {
        question: "at least 0.000000000000000000000000000001 mm",
        field: "length",
        description: "Total length of the rope in kilometers.",
        values: &["0".into(), "1000".into()],
    };
    assert_eq!(calculate(&input), None);
    assert_eq!(
        calculate(&Measurement {
            values: &input.values[..1],
            ..input
        })
        .unwrap(),
        ["length(mm)>=0.000000000000000000000000000001: false"]
    );
}

#[test]
fn compare_one_bound_in_the_requested_unit() {
    for (question, label, value, expected) in [
        (
            "Does the gross weight exceed 1000 g?",
            "Gross weight (kg)",
            "1",
            "n(g)>1000: false",
        ),
        (
            "残量って1Lを超えるかな？",
            "残量（mL）",
            "750",
            "n(L)>1: false",
        ),
        ("120cm以上？", "全長（mm）", "1200", "n(cm)>=120: true"),
        ("1.5kg未満？", "重量（g）", "1250", "n(kg)<1.5: true"),
        ("1L以上？", "容量（mL）", "750", "n(L)>=1: false"),
        (
            "1.5分を超える？",
            "所要時間（秒）",
            "90",
            "n(min)>1.5: false",
        ),
        ("2kWh以下？", "消費電力量（Wh）", "1500", "n(kWh)<=2: true"),
        ("over 1 minute", "Duration (s)", "61", "n(min)>1: true"),
        ("at most 3600 s", "Duration (h)", "1", "n(s)<=3600: true"),
    ] {
        assert_eq!(
            measurement_fact(question, "n", label, value).as_deref(),
            Some(expected),
            "{question}"
        );
    }
}
