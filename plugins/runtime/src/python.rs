use crate::{fields, types::Json};
use pyo3::{
    prelude::*,
    types::{PyBool, PyDict, PyFloat, PyInt, PyList},
};

impl Json for Bound<'_, PyAny> {
    fn field(&self, name: &str) -> Option<Self> {
        self.cast::<PyDict>().ok()?.get_item(name).ok()?
    }
    fn width(&self) -> Option<usize> {
        Some(self.cast::<PyDict>().ok()?.len())
    }
    fn keys(&self) -> Option<Vec<String>> {
        self.cast::<PyDict>().ok()?.keys().extract().ok()
    }
    fn index(&self, i: usize) -> Option<Self> {
        self.cast::<PyList>().ok()?.get_item(i).ok()
    }
    fn length(&self) -> Option<usize> {
        Some(self.cast::<PyList>().ok()?.len())
    }
    fn text(&self) -> Option<String> {
        self.extract().ok()
    }
    fn number(&self) -> Option<String> {
        if self.is_instance_of::<PyBool>()
            || !(self.is_instance_of::<PyFloat>() || self.is_instance_of::<PyInt>())
        {
            return None;
        }
        self.str().ok()?.extract().ok()
    }
}

#[pyfunction(signature = (question, reads, add, dimensions=None, /))]
pub(super) fn annotate(
    question: &str,
    reads: &Bound<'_, PyAny>,
    add: &Bound<'_, PyAny>,
    dimensions: Option<Vec<String>>,
) -> PyResult<()> {
    let mut result = Ok(());
    fields::annotate(
        question,
        reads,
        dimensions.as_deref(),
        |i, column, facts| {
            if result.is_ok() {
                result = add
                    .call1((
                        i,
                        &column.field,
                        &column.description,
                        column.array.as_deref(),
                        column.list,
                        facts,
                    ))
                    .map(drop);
            }
        },
    );
    result
}
