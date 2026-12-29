use std::ops::Range;

pub type Span = Range<usize>;
pub type Label = &'static str;
pub type Term = (Label, Label);

#[derive(Default)]
pub struct Graph {
    pub words: String,
    pub rows: Vec<u32>,
    pub count: usize,
    pub offset: usize,
    pub mode: Label,
}

pub struct Point {
    pub id: usize,
    pub start: usize,
    pub end: usize,
    pub unit: Label,
}
