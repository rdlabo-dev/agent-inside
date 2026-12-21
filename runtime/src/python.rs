use super::Turn;
use pyo3::prelude::*;

#[pymodule]
fn _turn(m: &Bound<'_, PyModule>) -> PyResult<()> {
    m.add_class::<Turn>()
}

#[pymethods]
impl Turn {
    #[new]
    fn init() -> Self {
        Self::new()
    }

    #[staticmethod]
    #[pyo3(name = "catalog")]
    fn py_catalog(input: &str) -> Option<String> {
        Self::catalog(input)
    }

    #[staticmethod]
    #[pyo3(name = "review_context")]
    fn py_review_context(input: &str) -> String {
        Self::review_context(input)
    }

    #[staticmethod]
    #[pyo3(name = "describe")]
    fn py_describe(description: &str, output: &str) -> String {
        Self::describe(description, output)
    }

    #[staticmethod]
    #[pyo3(name = "usage",signature=(left,right))]
    fn py_usage(left: Option<f64>, right: Option<f64>) -> Option<u64> {
        Self::usage(left, right).map(|v| v as u64)
    }

    #[staticmethod]
    #[pyo3(name = "image")]
    fn py_image(media: &str, size: usize, total: usize, count: usize) -> bool {
        Self::image(media, size, total, count)
    }

    #[staticmethod]
    #[pyo3(name = "allows", signature = (question_bytes, request_bytes, used, budget))]
    fn py_allows(
        question_bytes: usize,
        request_bytes: usize,
        used: Option<f64>,
        budget: Option<f64>,
    ) -> bool {
        Self::allows(question_bytes, request_bytes, used, budget)
    }

    #[pyo3(name = "step")]
    fn py_step(&mut self, receipt: &str) -> String {
        self.step(receipt)
    }
}
