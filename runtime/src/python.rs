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
    #[pyo3(name = "valid_plugins")]
    fn py_valid_plugins(ids: &str) -> bool {
        Self::valid_plugins(ids)
    }

    #[pyo3(name = "reads_match")]
    fn py_reads_match(&self, schemas: &str) -> bool {
        self.reads_match(schemas)
    }

    #[staticmethod]
    #[pyo3(name = "hook_changes")]
    fn py_hook_changes(stage: &str, replies: &str) -> Option<String> {
        Self::hook_changes(stage, replies)
    }
    #[staticmethod]
    #[pyo3(name = "plugin_changes")]
    fn py_plugin_changes(names: &str, read_count: usize, replies: &str) -> Option<String> {
        Self::plugin_changes(names, read_count, replies)
    }

    #[staticmethod]
    #[pyo3(name = "catalog")]
    fn py_catalog(input: &str) -> Option<String> {
        Self::catalog(input)
    }

    #[staticmethod]
    #[pyo3(name = "valid_model_json")]
    fn py_valid_model_json(text: &str) -> bool {
        Self::valid_model_json(text)
    }

    #[staticmethod]
    #[pyo3(name = "valid_app_json")]
    fn py_valid_app_json(text: &str) -> bool {
        Self::valid_app_json(text)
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
    #[pyo3(name = "reported_tokens", signature = (input, output, total))]
    fn py_reported_tokens(
        input: Option<f64>,
        output: Option<f64>,
        total: Option<f64>,
    ) -> Option<u64> {
        Self::reported_tokens(input, output, total).map(|v| v as u64)
    }

    #[staticmethod]
    #[pyo3(name = "text_limit")]
    fn py_text_limit() -> usize {
        Self::text_limit()
    }

    #[staticmethod]
    #[pyo3(name = "body_limit")]
    fn py_body_limit() -> usize {
        Self::body_limit()
    }

    #[staticmethod]
    #[pyo3(name = "valid_thread_id")]
    fn py_valid_thread_id(id: &str) -> bool {
        Self::valid_thread_id(id)
    }

    #[staticmethod]
    #[pyo3(name = "use_read_history")]
    fn py_use_read_history(op: &str, has_files: bool, has_screen: bool) -> bool {
        Self::use_read_history(op, has_files, has_screen)
    }

    #[staticmethod]
    #[pyo3(name = "action_thread")]
    fn py_action_thread(id: &str, action: &str) -> Option<String> {
        Self::action_thread(id, action)
    }

    #[staticmethod]
    #[pyo3(name = "chat_request")]
    fn py_chat_request(bytes: &[u8], model: bool, storage: bool, actions: bool) -> Option<String> {
        Self::chat_request(bytes, model, storage, actions)
    }

    #[staticmethod]
    #[pyo3(name = "chat_status")]
    fn py_chat_status(reason: &str) -> u16 {
        Self::chat_status(reason)
    }

    #[staticmethod]
    #[pyo3(name = "stop_message")]
    fn py_stop_message(reason: &str, detail: &str) -> String {
        Self::stop_message(reason, detail)
    }

    #[staticmethod]
    #[pyo3(name = "valid_filename")]
    fn py_valid_filename(name: &str) -> bool {
        Self::valid_filename(name)
    }

    #[staticmethod]
    #[pyo3(name = "media_type")]
    fn py_media_type(raw: &str) -> Option<String> {
        Self::media_type(raw)
    }

    #[staticmethod]
    #[pyo3(name = "stream")]
    fn py_stream(accept: &str) -> Option<bool> {
        Self::stream(accept)
    }

    #[staticmethod]
    #[pyo3(name = "limit_reason", signature = (question_bytes, request_bytes, used, budget))]
    fn py_limit_reason(
        question_bytes: usize,
        request_bytes: usize,
        used: Option<f64>,
        budget: Option<f64>,
    ) -> Option<String> {
        Self::limit_reason(question_bytes, request_bytes, used, budget)
    }

    #[staticmethod]
    #[pyo3(name = "request_omission")]
    fn py_request_omission(
        question_bytes: usize,
        previous_reads: bool,
        output_hints: bool,
        answer_hints: bool,
    ) -> Option<String> {
        Self::request_omission(question_bytes, previous_reads, output_hints, answer_hints)
    }

    #[pyo3(name = "step")]
    fn py_step(&mut self, receipt: &str) -> String {
        self.step(receipt)
    }
}
