use crate::fixture::Case;
use semantic_parsing_golf::{ParseResult, benchmark_support::Parser};
use std::{
    collections::{BTreeMap, BTreeSet},
    fmt::Write,
    hint::black_box,
    time::Instant,
};

pub const INITIAL: [&str; 15] = [
    "en", "ja", "zh", "ko", "fr", "de", "es", "pt", "ar", "hi", "th", "vi", "tr", "fi", "ru",
];
pub const UNSEEN: [&str; 6] = ["it", "nl", "pl", "id", "el", "sw"];
const REPEATS: usize = 30;

#[derive(Clone, Copy, Default)]
pub struct Prf {
    pub p: f64,
    pub r: f64,
    pub f1: f64,
}

fn ratio(num: usize, denom: usize) -> f64 {
    if denom == 0 {
        0.0
    } else {
        num as f64 / denom as f64
    }
}

impl Prf {
    fn from_counts(tp: usize, predicted: usize, gold: usize) -> Self {
        Self {
            p: ratio(tp, predicted),
            r: ratio(tp, gold),
            f1: ratio(2 * tp, predicted + gold),
        }
    }

    pub fn json(self) -> String {
        format!(
            "{{\"precision\":{},\"recall\":{},\"f1\":{}}}",
            self.p, self.r, self.f1
        )
    }
}

#[derive(Default)]
pub struct Counts {
    docs: usize,
    node_tp: usize,
    nodes_pred: usize,
    nodes_gold: usize,
    rel_tp: usize,
    rel_pred: usize,
    rel_gold: usize,
    spans_exact: usize,
    abstentions: usize,
}

impl Counts {
    fn add(&mut self, case: &Case, graph: &ParseResult<'_>) -> bool {
        let nodes: BTreeSet<_> = graph
            .nodes
            .iter()
            .map(|n| (n.span.start, n.span.end, format!("{:?}", n.kind)))
            .collect();
        let relations: BTreeSet<_> = graph
            .relations
            .iter()
            .map(|r| {
                let h = graph.nodes[r.head].span;
                let d = graph.nodes[r.dep].span;
                (h.start, h.end, d.start, d.end, format!("{:?}", r.kind))
            })
            .collect();
        let spans = |nodes: &BTreeSet<(usize, usize, String)>| {
            nodes
                .iter()
                .map(|&(a, b, _)| (a, b))
                .collect::<BTreeSet<_>>()
        };
        self.docs += 1;
        self.node_tp += nodes.intersection(&case.nodes).count();
        self.nodes_pred += nodes.len();
        self.nodes_gold += case.nodes.len();
        let correct = relations.intersection(&case.relations).count();
        self.rel_tp += correct;
        self.rel_pred += relations.len();
        self.rel_gold += case.relations.len();
        self.spans_exact += usize::from(spans(&nodes) == spans(&case.nodes));
        self.abstentions += usize::from(graph.relations.is_empty() || graph.abstained);
        correct != relations.len()
    }

    pub fn nodes(&self) -> Prf {
        Prf::from_counts(self.node_tp, self.nodes_pred, self.nodes_gold)
    }
    pub fn relations(&self) -> Prf {
        Prf::from_counts(self.rel_tp, self.rel_pred, self.rel_gold)
    }

    pub fn json(&self) -> String {
        format!(
            concat!(
                "{{\"docs\":{},\"nodes\":{},\"relations\":{},",
                "\"relation_tp\":{},\"relation_predicted\":{},\"relation_gold\":{},",
                "\"exact_span_accuracy\":{},\"coverage\":{},\"false_binding_rate\":{},\"abstention_rate\":{}}}"
            ),
            self.docs,
            self.nodes().json(),
            self.relations().json(),
            self.rel_tp,
            self.rel_pred,
            self.rel_gold,
            ratio(self.spans_exact, self.docs),
            self.relations().r,
            ratio(self.rel_pred - self.rel_tp, self.rel_pred),
            ratio(self.abstentions, self.docs)
        )
    }
}

#[derive(Clone, Copy)]
pub struct Performance {
    pub p50: f64,
    pub p95: f64,
    pub p99: f64,
    pub docs_s: f64,
    pub mb_s: f64,
}

impl Performance {
    pub fn json(self) -> String {
        format!(
            "{{\"p50_us\":{},\"p95_us\":{},\"p99_us\":{},\"docs_per_second\":{},\"mb_per_second\":{}}}",
            self.p50, self.p95, self.p99, self.docs_s, self.mb_s
        )
    }
}

fn perf(parser: Parser, texts: &[&str]) -> Performance {
    for &s in texts {
        black_box(parser(black_box(s)));
    }
    let mut times = Vec::with_capacity(texts.len() * REPEATS);
    let bytes = texts.iter().map(|s| s.len()).sum::<usize>() * REPEATS;
    let start = Instant::now();
    for _ in 0..REPEATS {
        for &s in texts {
            let start = Instant::now();
            black_box(parser(black_box(s)));
            times.push(start.elapsed().as_secs_f64() * 1e6);
        }
    }
    let elapsed = start.elapsed().as_secs_f64();
    times.sort_unstable_by(f64::total_cmp);
    let percentile = |p: usize| times[(times.len() * p).div_ceil(100) - 1];
    Performance {
        p50: percentile(50),
        p95: percentile(95),
        p99: percentile(99),
        docs_s: times.len() as f64 / elapsed,
        mb_s: bytes as f64 / elapsed / 1e6,
    }
}

struct Macro {
    nodes: Prf,
    relations: Prf,
}

struct Run {
    all: Counts,
    by_lang: BTreeMap<String, Counts>,
    native: Performance,
    len256: Performance,
    false_cases: Vec<String>,
}

impl Run {
    fn macro_for(&self, langs: &[&str]) -> Option<Macro> {
        let mut nodes = Prf::default();
        let mut relations = Prf::default();
        for lang in langs {
            let c = self.by_lang.get(*lang)?;
            for (acc, score) in [(&mut nodes, c.nodes()), (&mut relations, c.relations())] {
                acc.p += score.p;
                acc.r += score.r;
                acc.f1 += score.f1;
            }
        }
        let n = langs.len() as f64;
        for acc in [&mut nodes, &mut relations] {
            acc.p /= n;
            acc.r /= n;
            acc.f1 /= n;
        }
        Some(Macro { nodes, relations })
    }

    fn json(&self, memory: usize) -> String {
        let macro_json = |langs: &[&str]| {
            self.macro_for(langs).map_or("null".into(), |m| {
                format!(
                    "{{\"nodes\":{},\"relations\":{}}}",
                    m.nodes.json(),
                    m.relations.json()
                )
            })
        };
        let mut languages = String::new();
        for (i, (lang, counts)) in self.by_lang.iter().enumerate() {
            if i > 0 {
                languages.push(',');
            }
            let _ = write!(languages, "\"{lang}\":{}", counts.json());
        }
        format!(
            concat!(
                "{{\"peak_kb\":{},\"micro\":{},\"macro_initial\":{},\"macro_unseen\":{},",
                "\"by_lang\":{{{}}},\"latency\":{},\"latency_256\":{},\"false_cases\":{:?}}}"
            ),
            memory,
            self.all.json(),
            macro_json(&INITIAL),
            macro_json(&UNSEEN),
            languages,
            self.native.json(),
            self.len256.json(),
            self.false_cases
        )
    }
}

fn evaluate(parser: Parser, cases: &[Case]) -> Run {
    let mut all = Counts::default();
    let mut by_lang: BTreeMap<String, Counts> = BTreeMap::new();
    let mut false_cases = Vec::new();
    for case in cases {
        let graph = parser(&case.text);
        if all.add(case, &graph) {
            false_cases.push(case.id.clone());
        }
        by_lang
            .entry(case.lang.clone())
            .or_default()
            .add(case, &graph);
    }
    let inputs: Vec<_> = cases.iter().map(|c| c.text.as_str()).collect();
    let padded: Vec<String> = inputs
        .iter()
        .map(|s| {
            let text = format!("{s} | ");
            text.chars().cycle().take(256).collect()
        })
        .collect();
    let padded: Vec<_> = padded.iter().map(String::as_str).collect();
    Run {
        all,
        by_lang,
        native: perf(parser, &inputs),
        len256: perf(parser, &padded),
        false_cases,
    }
}

fn peak_kb() -> Result<usize, String> {
    std::fs::read_to_string("/proc/self/status")
        .map_err(|e| e.to_string())?
        .lines()
        .find_map(|line| {
            line.strip_prefix("VmHWM:")?
                .split_whitespace()
                .next()?
                .parse()
                .ok()
        })
        .ok_or_else(|| "VmHWM unavailable; this benchmark requires Linux /proc".into())
}

pub fn worker(name: &str, parser: Parser, set: &str, cases: &[Case]) -> Result<(), String> {
    let run = evaluate(parser, cases);
    let memory = peak_kb()?;
    let [node, rel] = [run.all.nodes(), run.all.relations()];
    let macro_label = |langs: &[&str]| {
        run.macro_for(langs).map_or("-".to_owned(), |m| {
            format!(
                "{:.1}/{:.1}/{:.1}",
                m.relations.p * 100.,
                m.relations.r * 100.,
                m.relations.f1 * 100.
            )
        })
    };
    eprintln!(
        "{name:<15} {:>5.1}/{:>5.1}/{:>5.1} {:>5.1}/{:>5.1}/{:>5.1} {:>17} {:>17} {:>9.2} {:>8}",
        node.p * 100.,
        node.r * 100.,
        node.f1 * 100.,
        rel.p * 100.,
        rel.r * 100.,
        rel.f1 * 100.,
        macro_label(&INITIAL),
        macro_label(&UNSEEN),
        run.len256.p95,
        memory
    );
    let all = &run.all;
    eprintln!(
        "  span {:>5.1}% | coverage {:>5.1}% | false bindings {:>5.1}% | abstain {:>5.1}% | p50/p95/p99 {:.2}/{:.2}/{:.2}µs | {:.0} docs/s, {:.2} MB/s | @256 {:.2}/{:.2}/{:.2}µs, {:.0} docs/s, {:.2} MB/s",
        ratio(all.spans_exact, all.docs) * 100.0,
        rel.r * 100.0,
        ratio(all.rel_pred - all.rel_tp, all.rel_pred) * 100.0,
        ratio(all.abstentions, all.docs) * 100.0,
        run.native.p50,
        run.native.p95,
        run.native.p99,
        run.native.docs_s,
        run.native.mb_s,
        run.len256.p50,
        run.len256.p95,
        run.len256.p99,
        run.len256.docs_s,
        run.len256.mb_s,
    );
    if name == "F" {
        eprintln!(
            "  F {set}: precision {:.2}% (>=99%: {}), P95 {:.2}µs (<=100µs: {}), false cases {:?}",
            rel.p * 100.,
            rel.p >= 0.99,
            run.len256.p95,
            run.len256.p95 <= 100.0,
            run.false_cases
        );
    }
    println!("{}", run.json(memory));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn relation_matches_require_direction_and_label() {
        let cases = crate::fixture::read(
            r#"[{"id":"x","lang":"en","category":"sample","text":"5 frogs","nodes":[[0,1,"Number"],[2,7,"Entity"]],"relations":[[2,7,0,1,"Quantity"]]}]"#,
        )
        .unwrap();
        let case = &cases[0];
        let mut graph = semantic_parsing_golf::parse(&case.text);
        let mut counts = Counts::default();
        assert!(!counts.add(case, &graph));
        assert_eq!(counts.rel_tp, 1);
        let relation = &mut graph.relations[0];
        std::mem::swap(&mut relation.head, &mut relation.dep);
        assert!(counts.add(case, &graph));
        let relation = &mut graph.relations[0];
        std::mem::swap(&mut relation.head, &mut relation.dep);
        relation.kind = semantic_parsing_golf::RelationKind::Unit;
        assert!(counts.add(case, &graph));
        let empty = semantic_parsing_golf::parse("");
        assert!(!counts.add(case, &empty));
        assert_eq!((counts.rel_tp, counts.rel_pred, counts.rel_gold), (1, 3, 4));
        assert_eq!(counts.spans_exact, 3);
        assert_eq!(counts.abstentions, 1);
    }
}
