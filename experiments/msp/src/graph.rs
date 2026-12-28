use crate::types::{Edge, Graph, Kind, Node, Relation, Span};
use std::fmt::Write;

impl Graph {
    pub(crate) fn source(&mut self, span: Span, kind: Kind, value: Option<String>) -> usize {
        let id = self.nodes.len();
        self.nodes.push(Node { span, kind, value });
        id
    }

    pub(crate) fn link(&mut self, from: usize, to: usize, relation: Relation) {
        self.edges.push(Edge { from, to, relation });
    }

    // Only fixed labels, decimal strings and byte positions cross this boundary.
    // Never interpolate arbitrary source text as JSON.
    pub fn json(&self) -> String {
        let mut out = String::from("{\"nodes\":[");
        for (id, node) in self.nodes.iter().enumerate() {
            if id != 0 {
                out.push(',');
            }
            let kind = match node.kind {
                Kind::Number => "number",
                Kind::Reference => "reference",
                Kind::Date => "date",
                Kind::Time => "time",
                Kind::Quoted => "quoted",
                Kind::Unit => "unit",
                Kind::Entity => "entity",
                Kind::Comparison => "comparison",
                Kind::Cue => "cue",
            };
            write!(
                out,
                r#"{{"id":{id},"span":[{},{}],"kind":"{kind}""#,
                node.span.start, node.span.end
            )
            .unwrap();
            if let Some(value) = &node.value {
                write!(out, r#","value":"{value}""#).unwrap();
            }
            out.push('}');
        }
        out.push_str("],\"edges\":[");
        for (i, edge) in self.edges.iter().enumerate() {
            if i != 0 {
                out.push(',');
            }
            let relation = match edge.relation {
                Relation::Quantity => "quantity",
                Relation::Unit => "unit",
                Relation::Minimum => "minimum",
                Relation::Maximum => "maximum",
                Relation::Range => "range",
            };
            let evidence = if edge.relation == Relation::Quantity {
                "structural"
            } else {
                "explicit"
            };
            write!(
                out,
                r#"{{"from":{},"to":{},"relation":"{relation}","evidence":"{evidence}"}}"#,
                edge.from, edge.to
            )
            .unwrap();
        }
        out.push_str("]}");
        out
    }
}
