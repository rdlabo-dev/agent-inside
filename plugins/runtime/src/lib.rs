//! One calculator shared by its TypeScript and Python bindings.
#![cfg_attr(target_arch = "wasm32", no_std)]

extern crate alloc;

#[cfg(target_arch = "wasm32")]
#[panic_handler]
fn panic(_: &core::panic::PanicInfo<'_>) -> ! {
    core::arch::wasm32::unreachable()
}

// Our Wasm modules own their memory and run on one thread.
#[cfg(all(target_arch = "wasm32", not(target_feature = "atomics")))]
#[global_allocator]
static ALLOCATOR: talc::wasm::WasmDynamicTalc = talc::wasm::new_wasm_dynamic_allocator();

#[cfg(target_arch = "wasm32")]
mod browser;
mod decimal;
pub mod fields;
mod number;
#[cfg(feature = "pyo3")]
mod python;
pub mod types;
pub mod unit;

include!(concat!(env!("OUT_DIR"), "/calculator.rs"));

#[cfg(feature = "pyo3")]
use pyo3::prelude::*;

// A factory may restrict the accepted physical quantities. Reuse the exact
// source-unit parser, including its ambiguity checks, in both bindings.
fn dimension(description: &str) -> Option<&'static str> {
    use types::Dimension::*;
    let source = unit::definition(&unit::normalize(description))?.1;
    Some(match source.dimension {
        Length => "length",
        Mass => "mass",
        Volume => "volume",
        Duration => "duration",
        Energy => "energy",
    })
}

// Skip opening the reads snapshot when there is no target to calculate.
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
#[cfg_attr(feature = "pyo3", pyfunction(signature = (question, /)))]
pub fn applicable(question: &str) -> bool {
    calculator::applicable(&unit::normalize(question))
}

#[cfg(feature = "pyo3")]
#[pymodule]
fn _calculators(module: &Bound<'_, PyModule>) -> PyResult<()> {
    module.add_function(wrap_pyfunction!(applicable, module)?)?;
    module.add_function(wrap_pyfunction!(python::annotate, module)?)
}
