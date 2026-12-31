use super::{Measurement, calculate};

fn length_fact(question: &str, field: &str, description: &str, value: &str) -> Option<String> {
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
    let description = "length は巻きに残っているひもの全長をミリメートルで記録した値です。";
    for (recorded, expected) in [
        ("120", "length=12cm"),
        ("1200", "length=120cm"),
        ("1199.99999999999999999", "length=119.999999999999999999cm"),
    ] {
        assert_eq!(
            length_fact(question, "length", description, recorded).as_deref(),
            Some(expected)
        );
    }
    assert_eq!(
        length_fact(
            "今の残りから120cm取れますか",
            "size",
            "Usable length of the pipe in meters.",
            "1.200"
        )
        .as_deref(),
        Some("size=120cm")
    );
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
            length_fact(question, "length", label, "120").as_deref(),
            Some(expected)
        );
    }
}

#[test]
fn a_different_length_is_missing_even_when_the_units_match() {
    let question = "有効長が89cm以上のものは？";
    let total = "ホースの全長をミリメートルで表す。";
    let usable = "ホースの有効長をミリメートルで表す。";
    assert_eq!(
        length_fact(question, "span", total, "890").as_deref(),
        Some("ホースの全長(mm), 有効長は未記載")
    );
    assert_eq!(
        length_fact(question, "span", usable, "890").as_deref(),
        Some("span(cm)>=89: true")
    );
    assert_eq!(
        length_fact("Total length over 890mm", "span", usable, "890").as_deref(),
        Some("ホースの有効長(mm), total length not reported")
    );
    assert_eq!(
        length_fact("全長と有効長が89cm以上", "span", total, "890"),
        None
    );
    assert_eq!(
        length_fact(question, "span", "Length of the hose in mm.", "890"),
        None
    );
}

#[test]
fn do_not_guess_units_or_hide_qualifiers() {
    for desc in [
        "",
        "Length of the pole in mm or cm.",
        "Length of the pole in cm.",
        "Length of the pole in mm, excluding the tip.",
        "Length in mm. This batch uses m.",
        "unit=cm\nひもの全長をミリメートルで記録した値です。",
    ] {
        assert_eq!(length_fact("120cm以上", "length", desc, "120"), None);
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
            length_fact(question, "length", description, "1"),
            None,
            "{question}"
        );
    }
}

#[test]
fn a_correction_retracts_the_original_subject_even_without_punctuation() {
    let desc = "ケーブルの全長をミリメートルで表す。";
    let note = |q| length_fact(q, "v", desc, "1200");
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
                length_fact(&format!("{q}{suffix}"), "v", desc, "1200"),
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
    assert_eq!(
        note("有効長が120cm以上のケーブル").as_deref(),
        Some("ケーブルの全長(mm), 有効長は未記載")
    );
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
