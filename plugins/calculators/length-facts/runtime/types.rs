use crate::types::{Number, Unit};
use alloc::string::String;

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Scope {
    Unspecified,
    Total,
    Usable,
    EndToEnd,
    Remaining,
}

pub(super) struct Field<'a> {
    pub noun: Option<&'a str>,
    pub scope: Scope,
}

pub(super) struct Quantity<'a> {
    pub unit: Unit,
    pub amount: &'a str,
    pub operator: Option<&'static str>,
    pub before: &'a str,
    pub after: &'a str,
}

pub(super) enum Evidence {
    Possible,
    Confirmed,
}

pub(super) struct Check {
    pub evidence: Evidence,
    pub stored: Unit,
    pub target: Unit,
    pub comparison: Option<(&'static str, Number, String)>,
}
