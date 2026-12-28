#[path = "bench/fixture.rs"]
mod fixture;
#[path = "bench/metrics.rs"]
mod metrics;

use semantic_parsing_golf::benchmark_support::{CANDIDATES, EXPERIMENTS, find};
use std::{
    collections::{BTreeMap, BTreeSet},
    env, fs,
    path::Path,
    process::{Command, ExitCode, Stdio},
};

fn fixture(set: &str) -> Result<Vec<fixture::Case>, String> {
    if !matches!(set, "dev" | "eval") {
        return Err(format!("unknown fixture: {set}"));
    }
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("benchmarks");
    let cases = fixture::read(
        &fs::read_to_string(root.join(format!("{set}.json"))).map_err(|e| e.to_string())?,
    )?;
    let langs: BTreeSet<_> = cases.iter().map(|c| c.lang.as_str()).collect();
    let mut expected: BTreeSet<_> = metrics::INITIAL.into_iter().collect();
    if set == "eval" {
        expected.extend(metrics::UNSEEN);
    }
    if langs != expected || cases.iter().any(|c| c.category.is_empty()) {
        return Err(format!("{set} fixture language/category validation failed"));
    }
    Ok(cases)
}

fn run() -> Result<(), String> {
    let args: Vec<_> = env::args().skip(1).collect();
    if let [mode, name, set] = args
        .iter()
        .map(String::as_str)
        .collect::<Vec<_>>()
        .as_slice()
        && matches!(*mode, "--worker")
    {
        let (parser, experimental) =
            find(name).ok_or_else(|| format!("unknown candidate: {name}"))?;
        if experimental && *set != "dev" {
            return Err("experimental runs are dev-only".into());
        }
        return metrics::worker(name, parser, set, &fixture(set)?);
    }
    let set = match args.as_slice() {
        [] => "both",
        [flag] if flag == "--dev-only" => "dev",
        _ => return Err("usage: bench [--dev-only]".into()),
    };
    let exe = env::current_exe().map_err(|e| e.to_string())?;
    let mut rows = BTreeMap::<&str, [String; 2]>::new();
    for (index, split) in ["dev", "eval"].into_iter().enumerate() {
        if index == 1 && set == "dev" {
            break;
        }
        for (group, names) in [
            ("Variants", &CANDIDATES[..6]),
            ("Size classes", &CANDIDATES[6..]),
            ("Dev ablations", EXPERIMENTS),
        ] {
            if index == 1 && group == "Dev ablations" {
                continue;
            }
            eprintln!("\n{group} ({split})");
            eprintln!(
                "Candidate       Node P/R/F1 (%)   Rel P/R/F1 (%)    15-lang P/R/F1    6-unseen P/R/F1  P95@256µs   HWM KB"
            );
            for &name in names {
                let output = Command::new(&exe)
                    .args(["--worker", name, split])
                    .stderr(Stdio::inherit())
                    .output()
                    .map_err(|e| e.to_string())?;
                if !output.status.success() {
                    return Err(format!("{name} worker failed: {}", output.status));
                }
                rows.entry(name)
                    .or_insert_with(|| ["null".into(), "null".into()])[index] =
                    String::from_utf8(output.stdout)
                        .map_err(|e| e.to_string())?
                        .trim()
                        .to_owned();
            }
        }
    }
    let rows: Vec<_> = CANDIDATES
        .iter()
        .chain(EXPERIMENTS)
        .map(|name| {
            let [dev, eval] = &rows[name];
            format!("{{\"name\":\"{name}\",\"dev\":{dev},\"eval\":{eval}}}")
        })
        .collect();
    let json = format!(
        "{{\n\"schema\":1,\n\"set\":\"{set}\",\n\"candidates\":[\n{}\n]\n}}\n",
        rows.join(",\n")
    );
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("benchmarks");
    let path = root.join(if set == "dev" {
        "dev-results.json"
    } else {
        "results.json"
    });
    fs::write(&path, json).map_err(|e| e.to_string())?;
    eprintln!("\nWrote {}", path.display());
    Ok(())
}

fn main() -> ExitCode {
    if let Err(e) = run() {
        eprintln!("{e}");
        return ExitCode::FAILURE;
    }
    ExitCode::SUCCESS
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn split_languages_and_category_coverage() {
        let dev = fixture("dev").unwrap();
        let eval = fixture("eval").unwrap();
        let categories: BTreeSet<_> = dev
            .iter()
            .chain(&eval)
            .map(|c| c.category.as_str())
            .collect();
        assert_eq!(categories.len(), 15);
        assert!(
            dev.iter()
                .all(|d| eval.iter().all(|e| d.text != e.text && d.id != e.id))
        );
    }

    #[test]
    fn invalid_fixture_is_rejected() {
        assert!(fixture::read("").is_err());
        assert!(fixture::read("[]trailing").is_err());
        assert!(fixture::read(r#"[{"id":"x","lang":"en","category":"x","text":"é","nodes":[[0,1,"Entity"]],"relations":[]}]"#).is_err());
    }
}
