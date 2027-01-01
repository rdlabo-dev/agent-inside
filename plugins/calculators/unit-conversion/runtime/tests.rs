use super::*;

fn note(question: &str, description: &str, value: &str) -> Option<String> {
    calculate(&Measurement {
        question,
        field: "value",
        description,
        values: &[value.to_owned()],
    })?
    .pop()
}

#[test]
fn metadata_preserves_competing_fields_even_when_already_in_the_requested_unit() {
    let question = "What is the mass of the shipment in kilograms?";
    let fields = [
        ("cost", "Shipment cost (JPY)"),
        ("gross", "Gross shipment mass (g)"),
        ("a", "Shipment mass (g)"),
        ("depth", "Shipment depth (cm)"),
        ("b", "Mass of the shipment (kg)"),
        ("wrongDimension", "Shipment mass (mL)"),
        ("previous", "Previous shipment mass (g)"),
    ];
    let matches: Vec<_> = fields
        .iter()
        .filter_map(|&(field, description)| {
            matches_field(question, field, description).then_some(field)
        })
        .collect();
    assert_eq!(matches, ["a", "b"]);
    assert_eq!(note(question, fields[4].1, "2"), None);
    for q in [
        "What was the shipment mass in kilograms?",
        "Don't show the shipment mass in kilograms.",
        "What is the shipment mass in kg if packed?",
        "How much does each shipment cost in yen?",
        "Show the final shipment mass in kilograms.",
    ] {
        assert!(
            fields
                .iter()
                .all(|&(field, description)| !matches_field(q, field, description)),
            "{q}"
        );
    }
}

#[test]
fn an_unnamed_source_is_only_a_competitor() {
    for (q, label) in [
        ("What is the shipment mass in kg?", "Mass (g)"),
        ("How wide is the workbench in meters?", "Width (mm)"),
        ("How many mL does this kettle hold?", "Capacity (L)"),
        ("各商品の重さをkgで", "重量（g）"),
        ("それぞれの商品は何グラム？", "重さ（kg）"),
        ("この箱の高さは何cm？", "高さ（mm）"),
    ] {
        assert!(matches_field(q, "v", label), "{q} {label}");
        assert_eq!(note(q, label, "1200"), None, "{q} {label}");
    }
}

#[test]
fn title_case_cannot_hide_a_second_measurement_or_change_a_code() {
    let question = "What is the shipment mass in kilograms?";
    for description in [
        "Shipment mass (g)",
        "Shipment Mass (kg)",
        "Mass of the Shipment (kg)",
        "Mass Of The Shipment (kg)",
        "Mass of a shipment In Kilograms",
    ] {
        assert!(matches_field(question, "n", description), "{description}");
    }
    assert_eq!(note(question, "Shipment Mass (kg)", "1.3"), None);
    assert_eq!(
        note(question, "Shipment Mass (g)", "1250").as_deref(),
        Some("1.25kg")
    );
    let box_weight = "How much does the shipping box weigh in kg?";
    assert!(matches_field(box_weight, "n", "Shipping Box Weight (kg)"));
    for code in ["AX-17", "LED", "eBook"] {
        let q = format!(
            "How much does the {} box weigh in kg?",
            code.to_ascii_lowercase()
        );
        assert!(!matches_field(&q, "n", &format!("{code} Box Weight (g)")));
    }
    let coded = "Can you show the AX-17 weight in kg?";
    assert!(matches_field(coded, "n", "AX-17 Weight (g)"));
    for label in [
        "ax-17 Weight (g)",
        "AX-17 Gross Weight (g)",
        "AX-17 Weight (mL)",
        "AX-17 Weight (MG)",
    ] {
        assert!(!matches_field(coded, "n", label), "{label}");
    }
}

#[test]
fn weigh_each_named_subject_but_never_infer_a_different_subject_or_scope() {
    let values = ["1050".into(), "500".into()];
    let batch = |question, description| {
        calculate(&Measurement {
            question,
            field: "n",
            description,
            values: &values,
        })
    };
    for q in [
        "How much does each parcel weigh in kilograms?",
        "How many kilograms does each parcel weigh?",
        "Can you show me the weight of each parcel in kg?",
        "Could you show each parcel’s weight in kg?",
        "Please show the weight for each parcel in kg.",
        "Can you show the weight in kilograms for each parcel?",
        "Could you tell me how much each parcel weighs in kg?",
    ] {
        for label in [
            "Parcel Weight (g)",
            "Weight of the parcel (g)",
            "Parcel mass (g)",
        ] {
            assert_eq!(
                batch(q, label).unwrap_or_default(),
                ["1.05kg", "0.5kg"],
                "{q} {label}"
            );
        }
        for label in [
            "Gross parcel weight (g)",
            "Parcel length (mm)",
            "Parcel weight per box (g)",
            "Parcels shipped (g)",
        ] {
            assert!(!matches_field(q, "n", label), "{q} {label}");
        }
    }
    for q in [
        "各商品の重さをkgで",
        "それぞれの商品は何キログラム？",
        "商品の重量はそれぞれ何kgですか？",
        "商品ごとの重さをkgで教えてください",
        "商品はそれぞれ何kg？",
    ] {
        for label in ["商品重量（g）", "商品の重さ（g）"] {
            assert_eq!(
                batch(q, label).unwrap_or_default(),
                ["1.05kg", "0.5kg"],
                "{q} {label}"
            );
        }
        for label in [
            "商品の総重量（g）",
            "商品の正味重量（g）",
            "商品の重さ（mL）",
            "梱包後の商品の重さ（g）",
        ] {
            assert!(!matches_field(q, "n", label), "{q} {label}");
        }
    }
    let q = "それぞれの商品は何グラム？";
    assert_eq!(
        batch(q, "商品の重量（kg）").unwrap(),
        ["1050000g", "500000g"]
    );
    for (question, label) in [
        (
            "How much does this parcel weigh in kg?",
            "Parcel Weight (g)",
        ),
        (
            "Can you show me the parcel weight in kg?",
            "Parcel Weight (g)",
        ),
        ("この商品の重さをkgで", "商品重量（g）"),
        ("この商品は何kg？", "商品の重さ（g）"),
        ("この商品の重さは何kgになりますか？", "商品重量（g）"),
    ] {
        assert_eq!(
            note(question, label, "1250").as_deref(),
            Some("1.25kg"),
            "{question}"
        );
        assert_eq!(batch(question, label), None, "{question}");
    }
    for (question, label) in [
        (
            "How much did each parcel weigh in kilograms?",
            "Parcel Weight (g)",
        ),
        (
            "How much does each parcel with wrapping weigh in kg?",
            "Parcel Weight (g)",
        ),
        ("How much does each box weigh in kg?", "Parcel Weight (g)"),
        (
            "Can you show each parcel's weight in KG?",
            "Parcel Weight (g)",
        ),
        (
            "Can you show each parcel's weight in kg if it is on sale?",
            "Parcel Weight (g)",
        ),
        (
            "Can you not show each parcel's weight in kg?",
            "Parcel Weight (g)",
        ),
        ("それぞれの商品は何グラム以下？", "商品重量（kg）"),
        ("各商品の重さをkgで教えないで", "商品の重さ（g）"),
        ("各商品の正味重量をkgで", "商品重量（g）"),
        ("各商品は何cm？", "商品の幅（mm）"),
        ("各商品は何cm？", "商品の重さ（mm）"),
        ("各商品は何kg？", "商品の価格（円）"),
        (
            "Show the net weight in kilograms for each parcel",
            "Parcel Weight (g)",
        ),
        (
            "Can you show the weight in kg for each parcel without packaging?",
            "Parcel Weight (g)",
        ),
        ("各容器は何kg？", "商品の重さ（g）"),
        ("この箱、商品の重さは何グラム？", "商品の箱の重さ（kg）"),
        ("この封筒、手紙の重量は何グラム？", "手紙の封筒の重量（kg）"),
    ] {
        assert!(!matches_field(question, "n", label), "{question} {label}");
    }
}

#[test]
fn keep_the_subject_and_qualifiers_when_rephrasing_a_quantity() {
    for (question, description, expected) in [
        (
            "What is the shipment mass in kilograms?",
            "Mass of the shipment (g)",
            "1.25kg",
        ),
        (
            "What is the length of the spool in meters?",
            "Spool length (mm)",
            "1.25m",
        ),
        (
            "How wide is the deck in meters?",
            "Width of the deck (cm)",
            "12.5m",
        ),
        (
            "How thick is the panel in cm?",
            "Panel thickness (mm)",
            "125cm",
        ),
        (
            "予備ロープの長さをmに直すといくつ？",
            "予備ロープの長さ（cm）",
            "12.5m",
        ),
        (
            "小包、1箱の重さをkgで教えて",
            "小包1箱の重さ（g）",
            "1.25kg",
        ),
        (
            "この水槽、内側の深さは何cm？",
            "水槽の内側の深さ（mm）",
            "125cm",
        ),
        ("ボトル容量をLで教えて", "ボトルの容量（mL）", "1.25L"),
    ] {
        assert_eq!(
            note(question, description, "1250").as_deref(),
            Some(expected),
            "{question}"
        );
    }
    for (question, description) in [
        (
            "What is the shipment mass in kilograms?",
            "Net mass of the shipment (g)",
        ),
        (
            "What is the length of the spool in meters?",
            "Spool width (mm)",
        ),
        (
            "How wide is the deck in meters?",
            "Width of the upper deck (cm)",
        ),
        ("How thick is the panel in cm?", "Panel height (mm)"),
        (
            "予備ロープの長さをmに直すと足りる？",
            "予備ロープの長さ（cm）",
        ),
        ("小包、2箱の重さをkgで教えて", "小包1箱の重さ（g）"),
        ("この水槽、外側の深さは何cm？", "水槽の内側の深さ（mm）"),
        ("ボトル容量をLで教えて", "ボトルの残容量（mL）"),
        ("ABは何cm？", "AのB（mm）"),
        ("A、Bは何cm？", "AB（mm）"),
        ("A、Bの長さは何cm？", "ABの長さ（mm）"),
        (
            "How wide is the wall in centimeters?",
            "Usable width of the wall (mm)",
        ),
    ] {
        assert_eq!(note(question, description, "1250"), None, "{question}");
    }
}

#[test]
fn multiple_readings_require_an_explicit_request_for_every_value() {
    let batch = |question, values: [&str; 2]| {
        calculate(&Measurement {
            question,
            field: "t",
            description: "所要時間（秒）",
            values: &values.map(str::to_owned),
        })
    };
    for q in [
        "それぞれの所要時間は何分ですか？",
        "所要時間をそれぞれ分で教えて",
    ] {
        assert_eq!(batch(q, ["45", "60"]).unwrap(), ["0.75min", "1min"]);
        assert_eq!(batch(q, ["45", "1"]), None);
        assert_eq!(batch(q, ["null", "60"]), None);
    }
    for q in [
        "所要時間は何分ですか？",
        "最初の所要時間は何分？",
        "所要時間の合計は何分？",
    ] {
        assert_eq!(batch(q, ["45", "60"]), None);
    }
    let values = ["1050".into(), "500".into()];
    let shipments = |question| {
        calculate(&Measurement {
            question,
            field: "mass",
            description: "Shipment mass (g)",
            values: &values,
        })
    };
    assert_eq!(
        shipments("What is the mass of each shipment in kilograms?").unwrap(),
        ["1.05kg", "0.5kg"]
    );
    assert_eq!(
        shipments("What is the mass of the shipment in kilograms?"),
        None
    );
    assert_eq!(
        shipments("Show each shipment mass in kg if it exceeds 1 kg"),
        None
    );
}

#[test]
fn an_explicit_measure_and_unit_allow_an_exact_conversion() {
    for (q, description, x, expected) in [
        (
            "What is the mass in grams?",
            "Mass in kilograms.",
            "1.205",
            "1205g",
        ),
        (
            "走行距離を m で教えて",
            "走行距離（ｋｍ）",
            "0.0035",
            "3.5m",
        ),
        ("所要時間は何分ですか？", "所要時間 (s)", "45", "0.75min"),
        (
            "How many kilograms is the shipment mass?",
            "Shipment mass (g)",
            "1250",
            "1.25kg",
        ),
        (
            "Volume in millilitres?",
            "Volume in litres",
            "0.93",
            "930mL",
        ),
        (
            "Please give me the energy in kWh.",
            "Energy (Wh)",
            "15",
            "0.015kWh",
        ),
        (
            "長さをｃｍに換算してください",
            "長さ (mm)",
            "35.00001",
            "3.500001cm",
        ),
        (
            "Length in cm",
            "Length (m)",
            "1.234567890123456789",
            "123.4567890123456789cm",
        ),
    ] {
        assert_eq!(note(q, description, x).as_deref(), Some(expected), "{q}");
    }
}

#[test]
fn a_mismatch_or_a_partial_expression_never_supplies_a_value() {
    for (q, description) in [
        ("Time in minutes", "Time (s)"),
        ("Weight in MG?", "Weight (g)"),
        ("ABC-17 in grams", "abc-17 (kg)"),
        ("Weight in grams", "Weight"),
        ("Weight in grams", "Weight in kg or g"),
        ("Weight in grams", "Weight (g) in kg"),
        ("Weight in grams", "Weight (kg/h)"),
        ("Weight in grams", "Weight (m)"),
        ("Is the mass under 1 kg per unit?", "Mass (g)"),
        ("運転時間は1時間半以上？", "運転時間（分）"),
        ("運転時間は15時 30分以下？", "運転時間（秒）"),
        ("所要時間は10分の1未満？", "所要時間（秒）"),
        ("全長をcmで", "有効長 (mm)"),
        ("Weight in kg?", "Weight (kg)"),
    ] {
        assert_eq!(note(q, description, "1"), None, "{q}: {description}");
    }
}
