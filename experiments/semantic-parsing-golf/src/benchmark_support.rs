//! Benchmark adapters. These experiments are not part of the default parser.
use crate::{
    ParseResult, golf,
    graph::{NodeKind, RelationKind, Span},
    maximum, micro, small, tiny, variants,
};

pub type Parser = for<'a> fn(&'a str) -> ParseResult<'a>;
pub const CANDIDATES: &[&str] = &[
    "A", "B", "C", "D", "E", "F", "Golf", "Tiny", "Micro", "Small", "Maximum",
];
pub const EXPERIMENTS: &[&str] = &["NoIdentifiers", "NoStructural", "Proximity"];

pub fn find(name: &str) -> Option<(Parser, bool)> {
    let p: Parser = match name {
        "A" => variants::variant_a,
        "B" => variants::variant_b,
        "C" => variants::variant_c,
        "D" => variants::variant_d,
        "E" => variants::variant_e,
        "F" => variants::variant_f,
        "Golf" => golf_graph,
        "Tiny" => tiny::parse,
        "Micro" => micro::parse,
        "Small" => small::parse,
        "Maximum" => maximum::parse,
        "NoIdentifiers" => small::parse_mode::<false, true>,
        "NoStructural" => small::parse_mode::<true, false>,
        "Proximity" => proximity,
        _ => return None,
    };
    Some((p, EXPERIMENTS.contains(&name)))
}

pub fn golf_graph(s: &str) -> ParseResult<'_> {
    let span = |r: std::ops::Range<usize>| Span {
        start: r.start,
        end: r.end,
    };
    let mut result = ParseResult::new(s);
    for (number, unit, entity) in golf::parse(s) {
        let number = span(number);
        let n = result.node(NodeKind::Number, number, number.text(s).parse().ok());
        let e = result.node(NodeKind::Entity, span(entity), None);
        result.bind(e, n, RelationKind::Quantity);
        if let Some(unit) = unit {
            let u = result.node(NodeKind::Unit, span(unit), None);
            result.bind(n, u, RelationKind::Unit);
        }
    }
    result
}

pub(crate) fn proximity(s: &str) -> ParseResult<'_> {
    let mut result = small::parse(s);
    if !result.abstained {
        return result;
    }
    for pair in tiny::scan(s, true).collect::<Vec<_>>().windows(2) {
        if let [n, e] = pair
            && n.number.is_some()
            && !tiny::guarded(s, n.span)
            && e.number.is_none()
            && e.span
                .text(s)
                .chars()
                .next()
                .is_some_and(char::is_alphabetic)
            && e.span.start - n.span.end <= 2
        {
            tiny::bind_quantity(&mut result, *n, Some(e.span), None, None);
        }
    }
    result
}
