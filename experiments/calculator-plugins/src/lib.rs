//! One read-only measurement contract for both experimental bindings.
#[path = "../../../runtime/src/decimal.rs"]
mod decimal;
mod number;
pub mod types;
pub mod unit;

include!(concat!(env!("OUT_DIR"), "/registry.rs"));
use types::{Measurement, Plugin};

#[cfg(feature = "pyo3")]
use pyo3::prelude::*;

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
#[cfg_attr(feature = "pyo3", pyfunction)]
pub fn registered(ids: Vec<String>) -> bool {
    valid(&ids)
}

fn valid(ids: &[String]) -> bool {
    ids.len() <= PLUGINS.len()
        && ids
            .iter()
            .enumerate()
            .all(|(i, id)| !ids[..i].contains(id) && PLUGINS.iter().any(|p| p.id == id))
}

// A factory may restrict the accepted physical quantities. Reuse the exact
// source-unit parser, including its ambiguity checks, in both bindings.
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
#[cfg_attr(feature = "pyo3", pyfunction)]
pub fn dimension(description: &str) -> Option<String> {
    use types::Dimension::*;
    let source = unit::definition(&unit::normalize(description))?.1;
    Some(
        match source.dimension {
            Length => "length",
            Mass => "mass",
            Volume => "volume",
            Duration => "duration",
            Energy => "energy",
        }
        .to_owned(),
    )
}

// Resolve an explicit target from public metadata before receiving any readings.
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
#[cfg_attr(feature = "pyo3", pyfunction)]
pub fn matches_field(id: &str, question: &str, field: &str, description: &str) -> bool {
    PLUGINS
        .iter()
        .any(|p| p.id == id && (p.matches_field)(question, field, description))
}

// The package binds the IDs. Callers supply only verified, current read data.
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
#[cfg_attr(feature = "pyo3", pyfunction)]
pub fn evaluate(
    ids: Vec<String>,
    question: &str,
    field: &str,
    description: &str,
    tokens: Vec<String>,
) -> Option<Vec<String>> {
    if ids.is_empty()
        || question.trim().is_empty()
        || field.is_empty()
        || description.trim().is_empty()
        || tokens.is_empty()
        || !valid(&ids)
    {
        return None;
    }
    let values: Vec<_> = tokens
        .iter()
        .map(|s| decimal::canonical(s))
        .collect::<Option<_>>()?;
    let input = Measurement {
        question,
        field,
        description,
        values: &values,
    };
    run(
        PLUGINS.iter().filter(|p| ids.iter().any(|id| id == p.id)),
        &input,
    )
}

// The first entry identifies the calculator. The rest correspond 1:1 to reads.
// A second applicable calculator is a conflict, not a registration priority.
fn run<'a>(
    active: impl Iterator<Item = &'a Plugin>,
    input: &Measurement<'_>,
) -> Option<Vec<String>> {
    let mut selected = None;
    for plugin in active {
        if let Some(mut facts) = (plugin.calculate)(input) {
            if selected.is_some()
                || facts.len() != input.values.len()
                || facts.iter().any(|s| s.trim().is_empty())
            {
                return None;
            }
            facts.insert(0, plugin.id.into());
            selected = Some(facts);
        }
    }
    selected
}

#[cfg(feature = "pyo3")]
#[pymodule]
fn _calculators(module: &Bound<'_, PyModule>) -> PyResult<()> {
    module.add_function(wrap_pyfunction!(registered, module)?)?;
    module.add_function(wrap_pyfunction!(dimension, module)?)?;
    module.add_function(wrap_pyfunction!(matches_field, module)?)?;
    module.add_function(wrap_pyfunction!(evaluate, module)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inject_an_independent_calculator_without_teaching_the_host_its_name() {
        let values = ["45".to_owned()];
        let input = Measurement {
            question: "所要時間は何分ですか？",
            field: "t",
            description: "所要時間（秒）",
            values: &values,
        };
        let other = Plugin {
            id: "test-only@1",
            matches_field: |_, _, _| false,
            calculate: |m| Some(m.values.iter().map(|v| format!("{}s", v)).collect()),
        };
        let second = &Plugin {
            id: "second@1",
            matches_field: |_, _, _| false,
            calculate: |_| Some(vec!["another".into()]),
        };
        assert_eq!(
            run([&other].into_iter(), &input).unwrap(),
            ["test-only@1", "45s"]
        );
        assert_eq!(run([&other, second].into_iter(), &input), None);
        assert_eq!(run([second, &other].into_iter(), &input), None);
    }

    #[test]
    fn discard_partial_and_empty_notes() {
        let values = ["120".to_owned(), "1200".to_owned()];
        let input = Measurement {
            question: "120cm以上",
            field: "length",
            description: "Total length of the rope in millimeters.",
            values: &values,
        };
        for plugin in [
            Plugin {
                id: "short",
                matches_field: |_, _, _| false,
                calculate: |_| Some(vec!["only one".into()]),
            },
            Plugin {
                id: "empty",
                matches_field: |_, _, _| false,
                calculate: |_| Some(vec!["first".into(), " ".into()]),
            },
        ] {
            assert!(run([&plugin].into_iter(), &input).is_none());
        }
    }
}
