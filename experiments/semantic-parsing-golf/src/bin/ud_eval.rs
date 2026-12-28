use semantic_parsing_golf::{
    RelationKind, Span,
    benchmark_support::{CANDIDATES, Parser, find},
};
use std::{
    collections::{BTreeMap, BTreeSet},
    env,
    fmt::Write,
    fs,
    path::Path,
    process::ExitCode,
};

const TREEBANKS: &str = include_str!("../../benchmarks/ud_treebanks.txt");
const DEVELOPMENT: &str = include_str!("../../benchmarks/ud_development.txt");
const INITIAL: [&str; 15] = [
    "en", "ja", "zh", "ko", "fr", "de", "es", "pt", "ar", "hi", "th", "vi", "tr", "fi", "ru",
];

#[derive(Clone, Copy, Debug, Eq, Ord, PartialEq, PartialOrd)]
enum Label {
    Quantity,
    Negation,
}

type Edge = (usize, usize, usize, usize, Label);

fn edge(head: Span, dep: Span, label: Label) -> Edge {
    (head.start, head.end, dep.start, dep.end, label)
}

#[derive(Default)]
struct Sentence<'a> {
    text: Option<&'a str>,
    tokens: Vec<(usize, usize, Option<Label>)>,
    surface: Vec<(&'a str, Option<usize>)>,
    mwt_end: usize,
}

impl<'a> Sentence<'a> {
    fn read(&mut self, line: &'a str) -> Result<(), String> {
        if let Some(text) = line.strip_prefix("# text =") {
            self.text = Some(text.strip_prefix(' ').unwrap_or(text));
        } else if !line.starts_with('#') {
            let cols: Vec<_> = line.split('\t').collect();
            let [id, form, _, _, _, feats, head, relation, _, _] = cols.as_slice() else {
                return Err("expected ten CoNLL-U columns".into());
            };
            if let Some((_, end)) = id.split_once('-') {
                self.mwt_end = number(end)?;
                self.surface.push((form, None));
            } else if !id.contains('.') {
                let id = number(id)?;
                if id > self.mwt_end {
                    self.surface.push((form, Some(id)));
                }
                let label = match relation.split(':').next() {
                    Some("nummod") => Some(Label::Quantity),
                    Some("advmod" | "aux") if feats.split('|').any(|f| f == "Polarity=Neg") => {
                        Some(Label::Negation)
                    }
                    _ => None,
                };
                self.tokens.push((id, number(head)?, label));
            }
        }
        Ok(())
    }

    fn gold(&self, text: &str) -> Option<(BTreeSet<Edge>, [usize; 2])> {
        let mut spans = BTreeMap::new();
        let mut rest = text;
        for &(form, id) in &self.surface {
            rest = rest.trim_start();
            let start = text.len() - rest.len();
            rest = rest.strip_prefix(form)?;
            if let Some(id) = id {
                spans.insert(
                    id,
                    Span {
                        start,
                        end: text.len() - rest.len(),
                    },
                );
            }
        }
        if !rest.trim().is_empty() {
            return None;
        }
        let mut unscorable = [0, 0];
        let mut gold = BTreeSet::new();
        for &(id, head, label) in &self.tokens {
            if let Some(label) = label {
                if let Some((&head, &dep)) = spans.get(&head).zip(spans.get(&id)) {
                    gold.insert(edge(head, dep, label));
                } else {
                    unscorable[label as usize] += 1;
                }
            }
        }
        Some((gold, unscorable))
    }
}

fn number(text: &str) -> Result<usize, String> {
    text.parse().map_err(|_| format!("invalid integer: {text}"))
}

#[derive(Default)]
struct Counts {
    tp: [usize; 2],
    predicted: [usize; 2],
    abstained: usize,
    projection_empty: usize,
}

fn score(text: &str, gold: &BTreeSet<Edge>, parser: Parser, counts: &mut Counts) {
    let graph = parser(text);
    let predicted: BTreeSet<_> = graph
        .relations
        .iter()
        .filter_map(|r| {
            let label = match r.kind {
                RelationKind::Quantity => Label::Quantity,
                RelationKind::Negation => Label::Negation,
                _ => return None,
            };
            Some(edge(
                graph.nodes[r.head].span,
                graph.nodes[r.dep].span,
                label,
            ))
        })
        .collect();
    counts.abstained += usize::from(graph.abstained || graph.relations.is_empty());
    counts.projection_empty += usize::from(predicted.is_empty());
    for prediction in &predicted {
        let kind = prediction.4 as usize;
        counts.predicted[kind] += 1;
        counts.tp[kind] += usize::from(gold.contains(prediction));
    }
}

struct Corpus {
    seen: usize,
    scored: usize,
    gold: [usize; 2],
    unscorable: [usize; 2],
    missing_text: usize,
    alignment_failures: usize,
    results: Vec<Counts>,
}

impl Corpus {
    fn read(data: &str, parsers: &[Parser]) -> Result<Self, String> {
        let mut corpus = Self {
            seen: 0,
            scored: 0,
            gold: [0, 0],
            unscorable: [0, 0],
            missing_text: 0,
            alignment_failures: 0,
            results: parsers.iter().map(|_| Counts::default()).collect(),
        };
        let mut sentence = Sentence::default();
        for (index, line) in data.lines().chain([""]).enumerate() {
            if line.trim().is_empty() {
                if !sentence.tokens.is_empty() {
                    corpus.add(&sentence, parsers);
                }
                sentence = Sentence::default();
            } else {
                sentence
                    .read(line)
                    .map_err(|error| format!("line {}: {error}", index + 1))?;
            }
        }
        if corpus.scored == 0 {
            return Err("no alignable sentences".into());
        }
        Ok(corpus)
    }

    fn add(&mut self, sentence: &Sentence<'_>, parsers: &[Parser]) {
        self.seen += 1;
        let Some(text) = sentence.text else {
            self.missing_text += 1;
            return;
        };
        let Some((gold, unscorable)) = sentence.gold(text) else {
            self.alignment_failures += 1;
            return;
        };
        self.scored += 1;
        for e in &gold {
            self.gold[e.4 as usize] += 1;
        }
        for (count, skipped) in self.unscorable.iter_mut().zip(unscorable) {
            *count += skipped;
        }
        for (&parser, counts) in parsers.iter().zip(&mut self.results) {
            score(text, &gold, parser, counts);
        }
    }
}

#[derive(Default)]
struct Rates {
    precision: f64,
    recall: f64,
    f1: f64,
    false_binding: f64,
    abstention: f64,
    projection_empty: f64,
}

fn ratio(n: usize, d: usize) -> f64 {
    if d == 0 { 0.0 } else { n as f64 / d as f64 }
}

impl Rates {
    fn from(corpus: &Corpus, candidate: usize) -> Self {
        let counts = &corpus.results[candidate];
        Self::from_counts(counts, corpus.gold.iter().sum(), corpus.scored)
    }

    fn from_counts(counts: &Counts, gold: usize, scored: usize) -> Self {
        let tp = counts.tp.iter().sum();
        let predicted = counts.predicted.iter().sum();
        Self {
            precision: ratio(tp, predicted),
            recall: ratio(tp, gold),
            f1: ratio(2 * tp, predicted + gold),
            false_binding: ratio(predicted - tp, predicted),
            abstention: ratio(counts.abstained, scored),
            projection_empty: ratio(counts.projection_empty, scored),
        }
    }

    fn mean(rates: &[Self]) -> Self {
        let n = rates.len() as f64;
        Self {
            precision: rates.iter().map(|r| r.precision).sum::<f64>() / n,
            recall: rates.iter().map(|r| r.recall).sum::<f64>() / n,
            f1: rates.iter().map(|r| r.f1).sum::<f64>() / n,
            false_binding: rates.iter().map(|r| r.false_binding).sum::<f64>() / n,
            abstention: rates.iter().map(|r| r.abstention).sum::<f64>() / n,
            projection_empty: rates.iter().map(|r| r.projection_empty).sum::<f64>() / n,
        }
    }

    fn json(&self) -> String {
        format!(
            "{{\"precision\":{},\"recall\":{},\"f1\":{},\"false_binding_rate\":{},\"abstention_rate\":{},\"empty_projection_rate\":{}}}",
            self.precision,
            self.recall,
            self.f1,
            self.false_binding,
            self.abstention,
            self.projection_empty
        )
    }
}

fn labeled_counts([quantity, negation]: [usize; 2]) -> String {
    format!("{{\"nummod\":{quantity},\"neg\":{negation}}}")
}

fn evaluate(root: &Path, split: &str) -> Result<(), String> {
    let mut manifest = TREEBANKS.lines();
    let release = manifest.next().ok_or("missing treebank release")?;
    let dir = root.join("ud").join(release);
    let mut languages = BTreeMap::new();
    let parsers: Vec<_> = CANDIDATES
        .iter()
        .map(|name| find(name).unwrap().0)
        .collect();
    let files: Vec<_> = if split == "test" {
        manifest.collect()
    } else {
        DEVELOPMENT
            .lines()
            .filter(|row| row.split_whitespace().nth(2) == Some(split))
            .collect()
    };
    for row in files {
        let stem = row
            .split_whitespace()
            .nth(1)
            .ok_or("missing treebank filename")?;
        let (lang, _) = stem.split_once('_').ok_or("missing language code")?;
        let filename = format!("{stem}-ud-{split}.conllu");
        let path = dir.join(&filename);
        let data = fs::read_to_string(&path).map_err(|e| {
            format!(
                "{}: {e}; run python3 scripts/fetch_ud.py --split {split}",
                path.display()
            )
        })?;
        let corpus = Corpus::read(&data, &parsers).map_err(|e| format!("{filename}: {e}"))?;
        if languages
            .insert(lang.to_owned(), (filename, corpus))
            .is_some()
        {
            return Err(format!("multiple files for language {lang}"));
        }
    }
    let unseen = languages
        .keys()
        .filter(|lang| !INITIAL.contains(&lang.as_str()))
        .count();
    if split == "test" && (INITIAL.iter().any(|lang| !languages.contains_key(*lang)) || unseen < 4)
    {
        return Err("expected all 15 initial languages and at least four unseen languages".into());
    }
    if languages.is_empty() {
        return Err(format!("no {split} treebanks"));
    }
    println!(
        "Universal Dependencies {release} {split}: {} languages ({unseen} unseen)",
        languages.len()
    );
    let mut output =
        format!("{{\n  \"release\":\"{release}\",\n  \"split\":\"{split}\",\n  \"languages\":{{\n");
    for (index, (lang, (filename, corpus))) in languages.iter().enumerate() {
        if index != 0 {
            output.push_str(",\n");
        }
        write!(output,
            "    \"{lang}\":{{\"file\":\"{filename}\",\"initial\":{},\"sentences\":{},\"scored\":{},\"missing_text\":{},\"alignment_failures\":{},\"gold\":{},\"unalignable_mwt_edges\":{}}}",
            INITIAL.contains(&lang.as_str()), corpus.seen, corpus.scored, corpus.missing_text,
            corpus.alignment_failures, labeled_counts(corpus.gold), labeled_counts(corpus.unscorable)
        ).unwrap();
    }
    output.push_str("\n  },\n  \"candidates\":{\n");
    println!(
        "Candidate    All micro P/R/F1 (%)       Initial macro P/R/F1 (%)    Unseen macro P/R/F1 (%)"
    );
    for (index, candidate) in CANDIDATES.iter().enumerate() {
        if index != 0 {
            output.push_str(",\n");
        }
        let (mut initial, mut unseen) = (Vec::new(), Vec::new());
        let (mut total, mut scored, mut gold) = (Counts::default(), 0, 0);
        writeln!(output, "    \"{candidate}\":{{\"by_language\":{{").unwrap();
        for (i, (lang, (_, corpus))) in languages.iter().enumerate() {
            if i != 0 {
                output.push_str(",\n");
            }
            let count = &corpus.results[index];
            for i in 0..2 {
                total.tp[i] += count.tp[i];
                total.predicted[i] += count.predicted[i];
            }
            total.abstained += count.abstained;
            total.projection_empty += count.projection_empty;
            scored += corpus.scored;
            gold += corpus.gold.iter().sum::<usize>();
            let rate = Rates::from(corpus, index);
            write!(
                output,
                "      \"{lang}\":{{\"rates\":{},\"tp\":{},\"predicted\":{},\"abstained\":{},\"projection_empty\":{}}}",
                rate.json(),
                labeled_counts(count.tp),
                labeled_counts(count.predicted),
                count.abstained,
                count.projection_empty
            )
            .unwrap();
            if INITIAL.contains(&lang.as_str()) {
                initial.push(rate);
            } else {
                unseen.push(rate);
            }
        }
        let a = Rates::mean(&initial);
        let b = (!unseen.is_empty()).then(|| Rates::mean(&unseen));
        let overall = Rates::from_counts(&total, gold, scored);
        write!(
            output,
            "\n    }},\"micro\":{},\"macro_initial\":{},\"macro_unseen\":{}}}",
            overall.json(),
            a.json(),
            b.as_ref().map_or_else(|| "null".into(), Rates::json)
        )
        .unwrap();
        let prf = |r: &Rates| {
            format!(
                "{:>7.2}/{:>6.2}/{:>6.2}",
                100.0 * r.precision,
                100.0 * r.recall,
                100.0 * r.f1
            )
        };
        println!(
            "{candidate:<12} {}         {}         {}",
            prf(&overall),
            prf(&a),
            b.as_ref().map_or_else(|| "-".into(), prf)
        );
    }
    output.push_str("\n  }\n}\n");
    let path = root.join(if split == "test" {
        "ud_results.json".into()
    } else {
        format!("ud_{split}_results.json")
    });
    fs::write(&path, output).map_err(|e| format!("{}: {e}", path.display()))?;
    println!("Wrote {}", path.display());
    Ok(())
}

fn main() -> ExitCode {
    let args: Vec<_> = env::args().skip(1).collect();
    let split = match args.as_slice() {
        [] => "test",
        [flag, split]
            if flag == "--split" && matches!(split.as_str(), "train" | "dev" | "test") =>
        {
            split
        }
        _ => {
            eprintln!("usage: ud_eval [--split train|dev|test]");
            return ExitCode::FAILURE;
        }
    };
    match evaluate(
        &Path::new(env!("CARGO_MANIFEST_DIR")).join("benchmarks"),
        split,
    ) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use semantic_parsing_golf::parse;

    #[test]
    fn aligns_unicode_and_unspaced_tokens_and_maps_both_labels() {
        let data = "# text = 17匹のカエル\n1\t17\t_\tNUM\t_\t_\t4\tnummod\t_\t_\n2\t匹\t_\tNOUN\t_\t_\t1\tclf\t_\t_\n3\tの\t_\tADP\t_\t_\t1\tcase\t_\t_\n4\tカエル\t_\tNOUN\t_\t_\t0\troot\t_\t_\n\n# text = Do not cancel the reservation.\n1\tDo\t_\tAUX\t_\t_\t3\taux\t_\t_\n2\tnot\t_\tPART\t_\tPolarity=Neg\t3\tadvmod\t_\t_\n3\tcancel\t_\tVERB\t_\t_\t0\troot\t_\t_\n4\tthe\t_\tDET\t_\t_\t5\tdet\t_\t_\n5\treservation\t_\tNOUN\t_\t_\t3\tobj\t_\t_\n6\t.\t_\tPUNCT\t_\t_\t3\tpunct\t_\t_";
        let corpus = Corpus::read(data, &[parse]).unwrap();
        assert_eq!(corpus.gold, [1, 1]);
        assert_eq!(corpus.results[0].tp, [1, 0]); // Parser's negation span is the whole "Do not".
        assert_eq!(corpus.results[0].predicted, [1, 1]);
        assert_eq!(corpus.results[0].abstained, 0);
    }

    #[test]
    fn counts_fused_edges_and_excludes_unalignable_sentences() {
        let data = "# text = can't\n1-2\tcan't\t_\t_\t_\t_\t_\t_\t_\t_\n1\tcan\t_\tVERB\t_\t_\t0\troot\t_\t_\n2\tnot\t_\tPART\t_\tPolarity=Neg\t1\taux\t_\t_\n2.1\tghost\t_\tVERB\t_\t_\t_\t_\t_\t_\n\n# text = different\n1\ttoken\t_\tNOUN\t_\t_\t0\troot\t_\t_";
        let corpus = Corpus::read(data, &[parse]).unwrap();
        assert_eq!(
            (corpus.seen, corpus.scored, corpus.alignment_failures),
            (2, 1, 1)
        );
        assert_eq!(corpus.unscorable, [0, 1]);
        assert_eq!(corpus.results[0].abstained, 1);
        assert_eq!(corpus.results[0].projection_empty, 1);
        assert_eq!(Rates::from(&corpus, 0).precision, 0.0);
    }

    #[test]
    fn matches_exact_head_and_dependent_for_prose() {
        let data = "# text = 7 человек.\n1\t7\t_\tNUM\t_\t_\t2\tnummod\t_\t_\n2\tчеловек\t_\tNOUN\t_\t_\t0\troot\t_\t_\n3\t.\t_\tPUNCT\t_\t_\t2\tpunct\t_\t_\n\n# text = I do not know.\n1\tI\t_\tPRON\t_\t_\t4\tnsubj\t_\t_\n2\tdo\t_\tAUX\t_\t_\t4\taux\t_\t_\n3\tnot\t_\tPART\t_\tPolarity=Neg\t4\tadvmod\t_\t_\n4\tknow\t_\tVERB\t_\t_\t0\troot\t_\t_\n5\t.\t_\tPUNCT\t_\t_\t4\tpunct\t_\t_";
        let corpus = Corpus::read(data, &[parse]).unwrap();
        assert_eq!(corpus.gold, [1, 1]);
        assert_eq!(corpus.results[0].tp, [1, 1]);
        assert_eq!(corpus.results[0].predicted, [1, 1]);
    }

    #[test]
    fn rejects_empty_and_malformed_data() {
        assert!(Corpus::read("", &[]).is_err());
        assert!(Corpus::read("# text = cats\n1\tcats", &[]).is_err());
    }
}
