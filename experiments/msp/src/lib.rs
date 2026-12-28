mod digits;
pub mod field;
mod graph;
pub mod length;
mod lexicon;
mod rules;
mod scan;
mod types;

#[cfg(target_arch = "wasm32")]
mod wasm;

use types::Kind;
pub use types::{Graph, Mode};

pub const LIMIT: usize = 16_384;

pub fn parse(text: &str, mode: Mode) -> Option<Graph> {
    if text.len() > LIMIT {
        return None;
    }
    let mut graph = Graph::default();
    scan::scan(text, mode, &mut graph);
    if mode != Mode::Numbers {
        rules::bind(text, &mut graph, mode == Mode::Graph);
    }
    Some(graph)
}
