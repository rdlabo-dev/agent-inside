pub struct Measurement<'a> {
    pub question: &'a str,
    pub field: &'a str,
    pub description: &'a str,
    pub values: &'a [String],
}

pub(crate) struct Plugin {
    pub id: &'static str,
    pub matches_field: fn(&str, &str, &str) -> bool,
    pub calculate: fn(&Measurement<'_>) -> Option<Vec<String>>,
}

#[derive(Clone, Copy)]
pub struct Number {
    pub raw: i128,
    pub places: i32,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Dimension {
    Length,
    Mass,
    Volume,
    Duration,
    Energy,
}

#[derive(Clone, Copy, PartialEq)]
pub struct Unit {
    pub symbol: &'static str,
    pub dimension: Dimension,
    pub scale: u32,
}
