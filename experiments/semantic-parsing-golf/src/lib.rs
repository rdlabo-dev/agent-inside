//! Deterministic partial semantic parsing with byte spans into the original input.

pub mod benchmark_support;
pub mod golf;
pub mod graph;
pub mod maximum;
pub mod micro;
mod prose;
pub mod small;
pub mod tiny;
pub mod variants;

#[cfg(target_arch = "wasm32")]
mod wasm;

pub use graph::{Node, NodeKind, ParseResult, Relation, RelationKind, Span};
pub use variants::{Variant, variant_a, variant_b, variant_c, variant_d, variant_e, variant_f};

pub fn parse(source: &str) -> ParseResult<'_> {
    Variant::default().parse(source)
}
