use crate::types::{Graph, Label, Span};
// Offsets and IDs stay numeric across the ABI. Only labels need UTF-8 decoding.
impl Graph {
    fn record(&mut self, tag: u32, a: usize, b: usize, fields: &[&str]) {
        self.rows.extend_from_slice(&[tag, a as u32, b as u32]);
        for value in fields {
            self.words.push_str(value);
            self.words.push('\0')
        }
    }
    pub fn node(&mut self, kind: Label, at: Span, value: &str, origin: Label) -> usize {
        let id = self.count;
        self.count += 1;
        let start = at.start + self.offset;
        let end = at.end + self.offset;
        if self.count <= 256 {
            self.record(0, start, end, &[kind, value, self.mode, origin]);
        }
        id
    }

    pub fn link(&mut self, from: usize, relation: Label, to: usize, origin: Label) {
        if self.count <= 256 {
            self.record(1, from, to, &[relation, origin]);
        }
    }
}
