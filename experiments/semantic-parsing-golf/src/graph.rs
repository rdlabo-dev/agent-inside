#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Span {
    pub start: usize,
    pub end: usize,
}

impl Span {
    /// Returns an empty slice if the span does not fit this source.
    pub fn text<'a>(&self, src: &'a str) -> &'a str {
        src.get(self.start..self.end).unwrap_or("")
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum NodeKind {
    Entity,
    Number,
    Unit,
    Modifier,
    Constraint,
    Action,
    Scope,
    Condition,
    Range,
    Unknown,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Node {
    pub id: usize,
    pub kind: NodeKind,
    pub span: Span,
    pub value: Option<f64>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum RelationKind {
    Quantity,
    Unit,
    Entity,
    Modifier,
    Maximum,
    Minimum,
    Exact,
    RangeMin,
    RangeMax,
    Target,
    Negation,
    Scope,
    Includes,
    Excludes,
    Condition,
    Comparison,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Relation {
    pub head: usize,
    pub dep: usize,
    pub kind: RelationKind,
}

#[derive(Debug, PartialEq)]
pub struct ParseResult<'a> {
    pub source: &'a str,
    pub nodes: Vec<Node>,
    pub relations: Vec<Relation>,
    pub abstained: bool,
}

impl<'a> ParseResult<'a> {
    pub(crate) fn new(source: &'a str) -> Self {
        Self {
            source,
            nodes: Vec::new(),
            relations: Vec::new(),
            abstained: true,
        }
    }

    pub(crate) fn node(&mut self, kind: NodeKind, span: Span, value: Option<f64>) -> usize {
        if let Some(node) = self
            .nodes
            .iter()
            .find(|node| node.kind == kind && node.span == span)
        {
            return node.id;
        }
        let id = self.nodes.len();
        self.nodes.push(Node {
            id,
            kind,
            span,
            value,
        });
        id
    }

    pub(crate) fn bind(&mut self, head: usize, dep: usize, kind: RelationKind) {
        let relation = Relation { head, dep, kind };
        if !self.relations.contains(&relation) {
            self.relations.push(relation);
        }
        self.abstained = false;
    }
}
