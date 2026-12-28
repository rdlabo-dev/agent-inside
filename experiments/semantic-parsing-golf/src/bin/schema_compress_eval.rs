use std::{borrow::Cow, env, fmt::Write, process::ExitCode};

use semantic_parsing_golf::{NodeKind, RelationKind, parse};

struct Case {
    tool: &'static str,
    field: &'static str,
    description: &'static str,
    facts: &'static [&'static str],
    question: &'static str,
    answer: &'static str,
    numeric: bool,
}

const CASES: &[Case] = &[
    Case {
        tool: "lookup_dimension_a",
        field: "length",
        description: "The total length of the product in centimeters.",
        facts: &["total", "of the product", "in centimeters"],
        question: "What is the product's total length in centimeters?",
        answer: "38",
        numeric: true,
    },
    Case {
        tool: "lookup_dimension_b",
        field: "length",
        description: "Length of the adjustable strap in inches, excluding its buckle.",
        facts: &["adjustable strap", "in inches", "excluding its buckle"],
        question: "What is the strap length in inches without its buckle?",
        answer: "24",
        numeric: true,
    },
    Case {
        tool: "lookup_price_a",
        field: "price",
        description: "Price per person including tax in Japanese yen.",
        facts: &["per person", "including tax", "in Japanese yen"],
        question: "What is the tax-inclusive price per person in Japanese yen?",
        answer: "4800",
        numeric: true,
    },
    Case {
        tool: "lookup_price_b",
        field: "price",
        description: "Price per person excluding tax in yen.",
        facts: &["per person", "excluding tax", "in yen"],
        question: "What is the price per person before tax in yen?",
        answer: "4000",
        numeric: true,
    },
    Case {
        tool: "lookup_event_a",
        field: "timestamp",
        description: "Timestamp when the shipment was dispatched, in UTC.",
        facts: &["shipment was dispatched", "in UTC"],
        question: "At what UTC timestamp was the shipment dispatched?",
        answer: "2026-12-28T08:15:00Z",
        numeric: false,
    },
    Case {
        tool: "lookup_event_b",
        field: "timestamp",
        description: "Timestamp when the shipment was delivered, in UTC.",
        facts: &["shipment was delivered", "in UTC"],
        question: "At what UTC timestamp was the shipment delivered?",
        answer: "2026-12-28T13:40:00Z",
        numeric: false,
    },
    Case {
        tool: "lookup_booking_a",
        field: "status",
        description: "Current reservation status; pending does not mean confirmed.",
        facts: &["current reservation", "pending does not mean confirmed"],
        question: "What is the current reservation status?",
        answer: "pending",
        numeric: false,
    },
    Case {
        tool: "lookup_expense_a",
        field: "amount",
        description: "Total reimbursable amount in euros, excluding tips.",
        facts: &["total reimbursable", "in euros", "excluding tips"],
        question: "What is the reimbursable total in euros without tips?",
        answer: "67",
        numeric: true,
    },
];

#[derive(Clone, Copy)]
enum Encoding {
    Original,
    Phrase,
    Semantic,
    SemanticDiff,
    None,
}

impl Encoding {
    const ALL: [Self; 5] = [
        Self::Original,
        Self::Phrase,
        Self::Semantic,
        Self::SemanticDiff,
        Self::None,
    ];

    fn label(self) -> &'static str {
        match self {
            Self::Original => "Original",
            Self::Phrase => "Phrase",
            Self::Semantic => "Semantic",
            Self::SemanticDiff => "Semantic Diff",
            Self::None => "None",
        }
    }

    fn encode(self, case: &Case) -> (Cow<'static, str>, bool) {
        match self {
            Self::Original => (case.description.into(), false),
            Self::Phrase => (
                case.description
                    .split_whitespace()
                    .filter(|word| !word.eq_ignore_ascii_case("the"))
                    .take(6)
                    .collect::<Vec<_>>()
                    .join(" ")
                    .into(),
                false,
            ),
            Self::Semantic | Self::SemanticDiff => semantic(
                case.description,
                matches!(self, Self::SemanticDiff).then_some(case.field),
            )
            .map_or_else(
                || (case.description.into(), true),
                |description| (description.into(), false),
            ),
            Self::None => ("".into(), false),
        }
    }
}

fn semantic(source: &str, field: Option<&str>) -> Option<String> {
    let graph = parse(source);
    let head = graph.relations.first()?.head;
    let node = graph.nodes.get(head)?;
    if graph.abstained || node.kind != NodeKind::Entity {
        return None;
    }
    let mut cues = Vec::new();
    let mut parts = Vec::new();
    let head_text = node.span.text(source);
    let subject = head_text
        .split_whitespace()
        .filter(|word| {
            !word.eq_ignore_ascii_case("the")
                && !field.is_some_and(|f| word.eq_ignore_ascii_case(f))
        })
        .collect::<Vec<_>>()
        .join(" ");
    if !subject.is_empty() {
        parts.push(subject);
    }
    for relation in &graph.relations {
        if relation.head != head {
            return None;
        }
        let dependent = graph.nodes.get(relation.dep)?.span.text(source);
        let cue = match relation.kind {
            RelationKind::Entity => "of the",
            RelationKind::Unit => "in",
            RelationKind::Scope => "per",
            RelationKind::Includes => "including",
            RelationKind::Excludes => "excluding",
            _ => return None,
        };
        cues.push(cue);
        parts.push(format!("{} {dependent}", cue.trim_end_matches(" the")));
    }
    let uncovered = |text: &str| {
        !text.chars().all(|c| c.is_whitespace() || c == '.')
            && !text.split_whitespace().all(|word| {
                cues.iter()
                    .flat_map(|cue| cue.split_whitespace())
                    .any(|c| c.eq_ignore_ascii_case(word))
            })
    };
    let mut spans: Vec<_> = graph.nodes.iter().map(|n| n.span).collect();
    spans.sort_unstable_by_key(|s| s.start);
    let mut end = 0;
    for span in spans {
        if span.start < end || uncovered(source.get(end..span.start)?) {
            return None;
        }
        end = span.end;
    }
    if uncovered(source.get(end..)?) {
        return None;
    }
    Some(parts.join(" "))
}

fn words(text: &str) -> impl Iterator<Item = &str> {
    text.split(|c: char| !c.is_alphanumeric())
        .filter(|word| !word.is_empty() && !word.eq_ignore_ascii_case("the"))
}

fn contains_fact(text: &str, fact: &str) -> bool {
    let text: Vec<_> = words(text).collect();
    let fact: Vec<_> = words(fact).collect();
    text.windows(fact.len()).any(|terms| {
        terms
            .iter()
            .zip(&fact)
            .all(|(a, b)| a.eq_ignore_ascii_case(b))
    })
}

fn overlap(text: &str, field: &str) -> usize {
    words(text)
        .filter(|word| word.eq_ignore_ascii_case(field))
        .count()
}

#[derive(Default)]
struct Metrics {
    chars: usize,
    tokens: usize,
    facts: usize,
    redundant: usize,
    fallbacks: usize,
}

fn measure(encoding: Encoding) -> Metrics {
    let mut metrics = Metrics::default();
    for case in CASES {
        let (description, fallback) = encoding.encode(case);
        let chars = description.chars().count();
        metrics.chars += chars;
        metrics.tokens += chars.div_ceil(4);
        metrics.facts += case
            .facts
            .iter()
            .filter(|fact| contains_fact(&description, fact))
            .count();
        metrics.redundant +=
            overlap(case.description, case.field).saturating_sub(overlap(&description, case.field));
        metrics.fallbacks += usize::from(fallback);
    }
    metrics
}

fn table() -> String {
    let original = measure(Encoding::Original);
    let facts: usize = CASES.iter().map(|case| case.facts.len()).sum();
    let overlap: usize = CASES
        .iter()
        .map(|case| overlap(case.description, case.field))
        .sum();
    let mut out = format!(
        "{} output fields; {facts} gold facts; {overlap} original field-name mentions\n\n",
        CASES.len()
    );
    out.push_str("| Variant | Characters | Estimated tokens | Size / original | Facts preserved | Redundancy removed | Exact fallbacks |\n");
    out.push_str("| --- | ---: | ---: | ---: | ---: | ---: | ---: |\n");
    let pct = |a, b| 100.0 * a as f64 / b as f64;
    for encoding in Encoding::ALL {
        let m = measure(encoding);
        let _ = writeln!(
            out,
            "| {} | {} | {} | {:.1}% | {}/{} ({:.1}%) | {}/{} ({:.1}%) | {} |",
            encoding.label(),
            m.chars,
            m.tokens,
            pct(m.chars, original.chars),
            m.facts,
            facts,
            pct(m.facts, facts),
            m.redundant,
            overlap,
            pct(m.redundant, overlap),
            m.fallbacks
        );
    }
    out
}

fn json_string(out: &mut String, s: &str) {
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            c if c <= '\u{1f}' => {
                let _ = write!(out, "\\u{:04x}", u32::from(c));
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

fn live_fixture() -> String {
    let mut out = String::from("{\"cases\":[");
    for (i, case) in CASES.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        out.push('{');
        for (key, value) in [
            ("tool", case.tool),
            ("field", case.field),
            ("question", case.question),
            ("answer", case.answer),
        ] {
            json_string(&mut out, key);
            out.push(':');
            json_string(&mut out, value);
            out.push(',');
        }
        out.push_str("\"result\":{");
        json_string(&mut out, case.field);
        out.push(':');
        if case.numeric {
            out.push_str(case.answer);
        } else {
            json_string(&mut out, case.answer);
        }
        out.push_str("},\"descriptions\":{");
        for (i, encoding) in Encoding::ALL.into_iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            json_string(&mut out, encoding.label());
            out.push(':');
            json_string(&mut out, &encoding.encode(case).0);
        }
        out.push_str("}}");
    }
    out.push_str("]}");
    out
}

fn main() -> ExitCode {
    let args: Vec<_> = env::args().skip(1).collect();
    match args.as_slice() {
        [] => print!("{}", table()),
        [flag] if flag == "--json" => println!("{}", live_fixture()),
        _ => {
            eprintln!("usage: schema_compress_eval [--json]");
            return ExitCode::FAILURE;
        }
    }
    ExitCode::SUCCESS
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semantic_diff_removes_only_field_overlap() {
        let length = &CASES[0];
        assert_eq!(
            Encoding::Semantic.encode(length).0,
            "total length of product in centimeters"
        );
        assert_eq!(
            Encoding::SemanticDiff.encode(length).0,
            "total of product in centimeters"
        );
        assert_eq!(
            measure(Encoding::Semantic).facts,
            measure(Encoding::SemanticDiff).facts
        );
        assert!(measure(Encoding::SemanticDiff).redundant > measure(Encoding::Semantic).redundant);
    }

    #[test]
    fn unsupported_and_partial_descriptions_are_not_rewritten() {
        assert!(semantic("", Some("length")).is_none());
        assert!(
            semantic(
                "The total length of the product in centimeters, excluding feet.",
                Some("length")
            )
            .is_none()
        );
        assert!(semantic("23 cm", Some("length")).is_none());
        assert_eq!(
            Encoding::SemanticDiff.encode(&CASES[4]),
            (CASES[4].description.into(), true)
        );
        assert_eq!(measure(Encoding::None).facts, 0);
        assert!(!contains_fact("price excluding tax", "including tax"));
    }
}
