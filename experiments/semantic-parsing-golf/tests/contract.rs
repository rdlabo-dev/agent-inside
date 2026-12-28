use semantic_parsing_golf::{
    NodeKind, ParseResult, RelationKind as R, Variant, golf, maximum, micro, parse, small, tiny,
};

fn edge(graph: &ParseResult<'_>, kind: R, head: &str, dep: &str) -> bool {
    graph.relations.iter().any(|r| {
        r.kind == kind
            && graph.nodes[r.head].span.text(graph.source) == head
            && graph.nodes[r.dep].span.text(graph.source) == dep
    })
}

#[test]
fn prose_binds_local_descriptors_in_longer_sentences() {
    for parser in [parse, small::parse, maximum::parse] {
        let text = "I read 12 pages yesterday, but I do not know the ending.";
        let graph = parser(text);
        assert!(edge(&graph, R::Quantity, "pages", "12"));
        assert!(edge(&graph, R::Negation, "know", "not"));
        assert!(edge(
            &parser("К нам пришли 7 человек."),
            R::Quantity,
            "человек",
            "7"
        ));
        assert!(parser("").abstained);
    }
}

#[test]
fn prose_does_not_bind_ambiguous_neighbors() {
    for text in [
        "Check Room 302 years from now.",
        "Read chapter 2 pages slowly.",
        "It lasted 2024 days.",
        "On May 17 people arrived.",
        "The trip took 3 to 5 hours.",
        "We now have 25 785 habitants.",
        "Cancel the second reservation, not the first.",
    ] {
        assert!(
            parse(text)
                .relations
                .iter()
                .all(|r| !matches!(r.kind, R::Quantity | R::Negation)),
            "{text}"
        );
    }
}

#[test]
fn required_quantity_patterns() {
    for (input, entity, unit) in [
        ("17匹のカエル", "カエル", Some("匹")),
        ("17 frogs", "frogs", None),
        ("17只青蛙", "青蛙", Some("只")),
        ("17 grenouilles", "grenouilles", None),
        ("カエル17匹", "カエル", Some("匹")),
        ("frogs × 17", "frogs", None),
    ] {
        let graph = parse(input);
        assert!(!graph.abstained, "{input}");
        assert!(
            edge(&graph, R::Quantity, entity, "17"),
            "{input}: {graph:?}"
        );
        assert_eq!(graph.relations.len(), if unit.is_some() { 2 } else { 1 });
        if let Some(unit) = unit {
            assert!(edge(&graph, R::Unit, "17", unit), "{input}");
        }
        assert!(std::ptr::eq(graph.source, input));
    }
}

#[test]
fn anchor_islands_do_not_cross_conjunctions() {
    let graph = parse("17匹のカエルと3羽の鳥");
    assert_eq!(graph.relations.len(), 4);
    assert!(edge(&graph, R::Quantity, "カエル", "17"));
    assert!(edge(&graph, R::Quantity, "鳥", "3"));
    assert!(edge(&graph, R::Unit, "17", "匹"));
    assert!(edge(&graph, R::Unit, "3", "羽"));
}

#[test]
fn composes_limits_and_preserves_the_original_phrase() {
    let graph = parse("5000円以下の赤ワイン");
    assert_eq!(graph.relations.len(), 3);
    assert!(edge(&graph, R::Unit, "5000", "円"));
    assert!(edge(&graph, R::Modifier, "5000", "以下"));
    assert!(edge(&graph, R::Maximum, "赤ワイン", "5000"));
    assert!(!edge(&graph, R::Quantity, "赤ワイン", "5000"));
    assert!(edge(&parse("at least 17 frogs"), R::Minimum, "frogs", "17"));
    assert!(edge(&parse("exactly 17 frogs"), R::Exact, "frogs", "17"));
}

#[test]
fn action_negation_is_not_inferred_from_contrast() {
    let graph = parse("予約をキャンセルしないで");
    assert!(edge(&graph, R::Negation, "キャンセル", "しないで"));
    assert!(edge(&graph, R::Target, "キャンセル", "予約"));
    let graph = parse("Don't cancel the reservation.");
    assert!(edge(&graph, R::Negation, "cancel", "Don't"));
    for input in [
        "Cancel the second reservation, not the first.",
        "Don't cancel the reservation; cancel the booking.",
        "予約をキャンセルしないで、変更して",
    ] {
        let graph = parse(input);
        assert!(graph.abstained, "{input}");
        assert!(graph.relations.is_empty(), "{input}");
    }
}

#[test]
fn schema_scope_and_unit_attach_to_field() {
    let graph = parse("Price per person including tax in Japanese yen.");
    assert_eq!(graph.relations.len(), 3);
    assert!(edge(&graph, R::Scope, "Price", "person"));
    assert!(edge(&graph, R::Includes, "Price", "tax"));
    assert!(edge(&graph, R::Unit, "Price", "Japanese yen"));
    let graph = parse("The total length of the product in centimeters.");
    assert_eq!(graph.relations.len(), 2);
    assert!(edge(&graph, R::Entity, "The total length", "product"));
    assert!(edge(&graph, R::Unit, "The total length", "centimeters"));
    assert!(parse("Price per person including ").abstained);
    assert!(edge(
        &parse("Price excluding tax."),
        R::Excludes,
        "Price",
        "tax"
    ));
    assert!(edge(
        &parse("Prix par personne."),
        R::Scope,
        "Prix",
        "par personne"
    ));
    assert!(edge(
        &parse("価格 一人あたり"),
        R::Scope,
        "価格",
        "一人あたり"
    ));
    assert!(parse("Prix par personne ou famille").abstained);
}

#[test]
fn avoids_identifiers_and_invalid_numeric_fragments() {
    for input in [
        "Order #17",
        "Order #17 frogs",
        "HTTP 404",
        "HTTP 404 frogs",
        "v2.0",
        "Room 302",
        "ID: 17",
        "No. 17",
        "第17",
        "第17匹のカエル",
        "ID: 17 frogs",
        "1,000 frogs",
        "1.2.3 frogs",
        "-17 frogs",
        "017 frogs",
        "17匹の",
        "17匹の鳥",
        "17 frogss",
        "17 cm frogs",
        "frogs × 17 birds",
    ] {
        let graph = parse(input);
        assert!(graph.abstained, "{input}: {graph:?}");
        assert!(graph.relations.is_empty(), "{input}");
    }
}

#[test]
fn finite_numbers_and_byte_offsets_survive_mixed_scripts() {
    for (input, digits) in [
        ("１７ frogs", "１７"),
        ("١٧ frogs", "١٧"),
        ("१७ frogs", "१७"),
        ("十七匹のカエル", "十七"),
        ("🙂١٧ frogs και ３羽の鳥", "١٧"),
    ] {
        let graph = parse(input);
        let number = graph
            .nodes
            .iter()
            .find(|n| n.span.text(input) == digits)
            .unwrap();
        assert_eq!(number.kind, NodeKind::Number);
        assert_eq!(number.value, Some(17.0));
        assert!(!graph.abstained);
        for node in &graph.nodes {
            assert!(input.get(node.span.start..node.span.end).is_some());
        }
    }
    let decimal = parse("١٧٫٥ cm");
    assert!(edge(&decimal, R::Unit, "١٧٫٥", "cm"));
    assert!(decimal.nodes.iter().any(|node| node.value == Some(17.5)));
}

#[test]
fn multilingual_entity_table() {
    for echo in [
        "カエル",
        "frogs",
        "青蛙",
        "grenouilles",
        "ranas",
        "Frösche",
        "sapos",
        "лягушек",
        "ضفادع",
        "मेंढक",
        "กบ",
        "ếch",
        "개구리",
        "kurbağa",
    ] {
        let input = format!("17 {echo}");
        assert!(edge(&parse(&input), R::Quantity, echo, "17"), "{input}");
    }
}

#[test]
fn ranges_comparisons_and_conditions_do_not_become_exact_quantities() {
    let graph = parse("10–17 frogs");
    assert!(edge(&graph, R::RangeMin, "10–17", "10"));
    assert!(edge(&graph, R::RangeMax, "10–17", "17"));
    assert!(edge(&graph, R::Quantity, "frogs", "10–17"));
    assert!(parse("17–10 frogs").abstained);
    assert!(parse("Order #10–17 frogs").abstained);
    assert!(edge(
        &parse("more than 17 frogs"),
        R::Comparison,
        "frogs",
        "17"
    ));
    assert!(edge(
        &parse("Notify me if the price changes."),
        R::Condition,
        "Notify",
        "the price changes"
    ));
    assert!(parse("Notify me if").abstained);
}

#[test]
fn algorithms_and_size_classes_are_callable() {
    let text = "17匹のカエル";
    for variant in [Variant::C, Variant::D, Variant::E, Variant::F] {
        assert!(edge(&variant.parse(text), R::Quantity, "カエル", "17"));
        assert!(variant.parse("HTTP 404 frogs").abstained);
    }
    assert!(Variant::A.parse("17 ×").abstained);
    assert!(
        Variant::A
            .parse("17 ×")
            .nodes
            .iter()
            .any(|n| n.span.text("17 ×") == "×")
    );
    assert!(
        Variant::B
            .parse("十七 frogs")
            .nodes
            .iter()
            .any(|n| n.value == Some(17.0))
    );
    for text in [
        "17 frogs",
        "17匹のカエル",
        "17只青蛙",
        "カエル17匹",
        "frogs × 17",
    ] {
        assert_eq!(golf::parse(text).len(), 1, "{text}");
    }
    assert!(golf::parse("Order #17 frogs").is_empty());
    assert!(edge(
        &tiny::parse("under １７ frogs"),
        R::Maximum,
        "frogs",
        "１７"
    ));
    assert!(edge(
        &micro::parse("10 to 17 grenouilles"),
        R::RangeMax,
        "10 to 17",
        "17"
    ));
    assert!(edge(
        &small::parse("Total length of the product in cm."),
        R::Unit,
        "Total length",
        "cm"
    ));
    assert!(edge(&maximum::parse("17 litros"), R::Unit, "17", "litros"));
}

#[test]
fn empty_incomplete_and_unrecognized_inputs_are_safe() {
    for input in [
        "",
        "   ",
        "🙂",
        "abc日本語👩‍🚀a\u{0301}\u{200f}العربية",
        "frrrogs×",
        "under ",
        "예약",
        "१७ ",
        "17e2 frogs",
    ] {
        for variant in [
            Variant::A,
            Variant::B,
            Variant::C,
            Variant::D,
            Variant::E,
            Variant::F,
        ] {
            let graph = variant.parse(input);
            assert_eq!(graph, variant.parse(input));
            assert!(graph.abstained, "{input}: {variant:?}");
            assert!(graph.relations.is_empty());
            for (id, node) in graph.nodes.iter().enumerate() {
                assert_eq!(node.id, id);
                assert!(input.get(node.span.start..node.span.end).is_some());
            }
        }
    }
}
