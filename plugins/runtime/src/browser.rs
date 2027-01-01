use crate::{fields, types::Json};
use alloc::{string::String, vec::Vec};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(typescript_type = "string[]")]
    pub type Strings;
    #[wasm_bindgen(constructor, js_class = Array)]
    fn new() -> Strings;
    #[wasm_bindgen(method, getter)]
    fn length(this: &Strings) -> usize;
    #[wasm_bindgen(method, indexing_getter)]
    fn get(this: &Strings, idx: usize) -> String;
    #[wasm_bindgen(method)]
    fn push(this: &Strings, value: &str);

    #[wasm_bindgen(typescript_type = "unknown")]
    #[derive(Clone)]
    pub type Value;
    #[wasm_bindgen(js_namespace=Object, js_name=hasOwn)]
    fn has_own(value: &Value, key: &str) -> bool;
    #[wasm_bindgen(js_namespace=Object, js_name=keys)]
    fn names(value: &Value) -> Strings;
    #[wasm_bindgen(js_namespace=Array, js_name=isArray)]
    fn is_array(value: &Value) -> bool;
    #[wasm_bindgen(js_namespace=JSON,js_name=stringify)]
    fn stringify(value: &Value) -> String;
    #[wasm_bindgen(method, indexing_getter)]
    fn property(this: &Value, key: &str) -> Value;
    #[wasm_bindgen(method, indexing_getter)]
    fn item(this: &Value, idx: usize) -> Value;
    #[wasm_bindgen(method,getter,js_name=length)]
    fn size(this: &Value) -> usize;

    #[wasm_bindgen(
        typescript_type = "{ add(index: number, field: string, description: string, array: string | undefined, list: boolean, facts: string[]): void }"
    )]
    pub type Writer;
    #[wasm_bindgen(method)]
    fn add(
        this: &Writer,
        index: usize,
        field: &str,
        description: &str,
        array: Option<String>,
        list: bool,
        facts: &Strings,
    );
}

impl Json for Value {
    fn field(&self, key: &str) -> Option<Self> {
        (self.is_object() && has_own(self, key)).then(|| self.property(key))
    }
    fn width(&self) -> Option<usize> {
        (self.is_object() && !is_array(self)).then(|| names(self).length())
    }
    fn keys(&self) -> Option<Vec<String>> {
        (self.is_object() && !is_array(self)).then(|| names(self).values())
    }
    fn index(&self, i: usize) -> Option<Self> {
        (i < self.length()?).then(|| self.item(i))
    }
    fn length(&self) -> Option<usize> {
        is_array(self).then(|| self.size())
    }
    fn text(&self) -> Option<String> {
        self.as_string()
    }
    fn number(&self) -> Option<String> {
        self.as_f64().map(|_| stringify(self))
    }
}

impl Strings {
    fn values(&self) -> Vec<String> {
        let count = self.length();
        let mut values = Vec::with_capacity(count);
        for i in 0..count {
            values.push(self.get(i));
        }
        values
    }
    fn from_slice(facts: &[String]) -> Self {
        let output = Self::new();
        for fact in facts {
            output.push(fact);
        }
        output
    }
}

#[wasm_bindgen]
pub fn annotate(question: &str, reads: &Value, writer: &Writer, dimensions: Option<Strings>) {
    let dimensions = dimensions.map(|d| d.values());
    fields::annotate(
        question,
        reads,
        dimensions.as_deref(),
        |i, column, facts| {
            writer.add(
                i,
                &column.field,
                &column.description,
                column.array.clone(),
                column.list,
                &Strings::from_slice(facts),
            );
        },
    );
}
