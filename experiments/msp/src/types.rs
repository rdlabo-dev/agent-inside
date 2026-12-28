use std::ops::Range;

pub type Span = Range<usize>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    Numbers,
    Anchors,
    Graph,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Number,
    Reference,
    Date,
    Time,
    Quoted,
    Unit,
    Entity,
    Comparison,
    Cue,
}

#[derive(Debug)]
pub struct Node {
    pub span: Span,
    pub kind: Kind,
    pub value: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Relation {
    Unit,
    Quantity,
    Minimum,
    Maximum,
    Range,
}

#[derive(Debug)]
pub struct Edge {
    pub from: usize,
    pub to: usize,
    pub relation: Relation,
}

#[derive(Default, Debug)]
pub struct Graph {
    pub(crate) nodes: Vec<Node>,
    pub(crate) edges: Vec<Edge>,
}
