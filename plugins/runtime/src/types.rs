use alloc::string::String;

pub(crate) enum Marker {
    First,
    Last,
    LastIgnoringCase,
}

pub struct Measurement<'a> {
    pub question: &'a str,
    pub field: &'a str,
    pub description: &'a str,
    pub values: &'a [String],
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

pub struct Column {
    pub tool: String,
    pub field: String,
    pub description: String,
    pub integer: bool,
    pub width: usize,
    pub list: bool,
    pub array: Option<String>,
}

pub trait Json: Clone {
    fn field(&self, name: &str) -> Option<Self>;
    fn width(&self) -> Option<usize>;
    fn keys(&self) -> Option<alloc::vec::Vec<String>>;
    fn index(&self, i: usize) -> Option<Self>;
    fn length(&self) -> Option<usize>;
    fn text(&self) -> Option<String>;
    fn number(&self) -> Option<String>;
}

#[derive(Clone, Copy, PartialEq)]
pub enum Prefix {
    Plain,
    Each,
    Shared,
    SourceOnly,
}
