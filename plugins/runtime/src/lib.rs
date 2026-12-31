//! One calculator shared by its TypeScript and Python bindings.
#![cfg_attr(target_arch = "wasm32", no_std)]

extern crate alloc;
use alloc::{borrow::ToOwned, string::String, vec::Vec};

#[cfg(target_arch = "wasm32")]
#[panic_handler]
fn panic(_: &core::panic::PanicInfo<'_>) -> ! {
    core::arch::wasm32::unreachable()
}

// Our Wasm modules own their memory and run on one thread.
#[cfg(all(target_arch = "wasm32", not(target_feature = "atomics")))]
#[global_allocator]
static ALLOCATOR: talc::wasm::WasmDynamicTalc = talc::wasm::new_wasm_dynamic_allocator();

#[path = "../../../runtime/src/decimal.rs"]
mod decimal;
mod number;
pub mod types;
pub mod unit;

include!(concat!(env!("OUT_DIR"), "/calculator.rs"));
use types::Measurement;

#[cfg(feature = "pyo3")]
use pyo3::prelude::*;

// A factory may restrict the accepted physical quantities. Reuse the exact
// source-unit parser, including its ambiguity checks, in both bindings.
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
#[cfg_attr(feature = "pyo3", pyfunction(signature = (description, /)))]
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
#[cfg_attr(feature = "pyo3", pyfunction(signature = (question, field, description, /)))]
pub fn matches_field(question: &str, field: &str, description: &str) -> bool {
    calculator::matches_field(question, field, description)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
#[cfg_attr(feature = "pyo3", pyfunction(signature = (question, field, description, tokens, /)))]
pub fn evaluate(
    question: &str,
    field: &str,
    description: &str,
    tokens: Vec<String>,
) -> Option<Vec<String>> {
    if question.trim().is_empty()
        || field.trim().is_empty()
        || description.trim().is_empty()
        || tokens.is_empty()
        || !matches_field(question, field, description)
    {
        return None;
    }
    let mut values = tokens;
    for token in &mut values {
        *token = decimal::canonical(token)?;
    }
    let input = Measurement {
        question,
        field,
        description,
        values: &values,
    };
    calculator::calculate(&input)
        .filter(|facts| facts.len() == values.len() && facts.iter().all(|s| !s.trim().is_empty()))
}

#[cfg(feature = "pyo3")]
#[pymodule]
fn _calculators(module: &Bound<'_, PyModule>) -> PyResult<()> {
    module.add_function(wrap_pyfunction!(dimension, module)?)?;
    module.add_function(wrap_pyfunction!(matches_field, module)?)?;
    module.add_function(wrap_pyfunction!(evaluate, module)?)
}
