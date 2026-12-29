pub mod compare;
mod events;
mod graph;
mod numbers;
mod scope;
mod time;
mod types;
#[cfg(target_arch = "wasm32")]
mod wasm;
mod words;

use types::Graph;

pub const LIMIT: usize = 8192;

// source 0 is an utterance, 1 a tool description, 2 a schema field description.
pub fn parse(text: &str, source: u32) -> Option<Graph> {
    if text.len() > LIMIT || source > 2 || text.contains('\0') {
        return None;
    }
    let mut g = Graph::default();
    let mut lower = text.to_ascii_lowercase();
    let mut positions = Vec::new();
    // Compatibility-width ASCII has three UTF-8 bytes. Map each boundary back to the caller's input.
    if lower.as_bytes().contains(&0xef) {
        let mut folded = String::with_capacity(text.len());
        for (i, ch) in lower.char_indices() {
            let c = if matches!(ch, '！'..='～') {
                ((ch as u32 - 0xfee0) as u8 as char).to_ascii_lowercase()
            } else {
                ch
            };
            positions.resize(folded.len() + c.len_utf8(), i);
            folded.push(c)
        }
        positions.push(text.len());
        lower = folded
    }
    if source == 2 {
        g.mode = "definition";
        numbers::definition(&lower, &mut g)
    } else {
        scope::sentences(&lower, source == 1, &mut g);
    }
    if !positions.is_empty() {
        for row in g
            .rows
            .as_chunks_mut::<3>()
            .0
            .iter_mut()
            .filter(|x| x[0] == 0)
        {
            for p in &mut row[1..] {
                *p = positions[*p as usize] as u32;
            }
        }
    }
    (g.count > 0 && g.count <= 256).then_some(g)
}
