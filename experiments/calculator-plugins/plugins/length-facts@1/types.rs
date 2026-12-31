use crate::types::Unit;

#[derive(PartialEq)]
pub(super) enum Scope {
    Total,
    Usable,
}

pub(super) struct Field<'a> {
    pub label: &'a str,
    pub unit: Unit,
    pub scope: Option<Scope>,
}

pub(super) struct Quantity<'a> {
    pub unit: Unit,
    pub amount: &'a str,
    pub operator: Option<&'static str>,
    pub before: &'a str,
    pub after: &'a str,
}

pub(super) type Mention = (Scope, &'static str, &'static str);
