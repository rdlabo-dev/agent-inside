use std::{collections::BTreeSet, fmt::Debug};

pub type Node = (usize, usize, String);
pub type Relation = (usize, usize, usize, usize, String);

pub struct Case {
    pub id: String,
    pub lang: String,
    pub category: String,
    pub text: String,
    pub nodes: BTreeSet<Node>,
    pub relations: BTreeSet<Relation>,
}

struct Reader<'a>(&'a str);

impl Reader<'_> {
    fn take(&mut self, token: &str) -> bool {
        self.0 = self.0.trim_start();
        if let Some(rest) = self.0.strip_prefix(token) {
            self.0 = rest;
            true
        } else {
            false
        }
    }

    fn expect(&mut self, token: &str) -> Result<(), String> {
        self.take(token).then_some(()).ok_or_else(|| {
            let next: String = self.0.chars().take(24).collect();
            format!("expected {token:?} before {next:?}")
        })
    }

    fn string(&mut self) -> Result<String, String> {
        self.expect("\"")?;
        let mut out = String::new();
        let mut chars = self.0.char_indices();
        while let Some((i, c)) = chars.next() {
            match c {
                '"' => {
                    self.0 = &self.0[i + 1..];
                    return Ok(out);
                }
                '\\' => out.push(match chars.next().map(|(_, c)| c) {
                    Some('"' | '\\' | '/') => self.0.as_bytes()[i + 1] as char,
                    Some('n') => '\n',
                    Some('r') => '\r',
                    Some('t') => '\t',
                    Some('b') => '\u{8}',
                    Some('f') => '\u{c}',
                    _ => return Err("use literal UTF-8 for fixture Unicode".into()),
                }),
                c if c.is_control() => return Err("unescaped control character".into()),
                c => out.push(c),
            }
        }
        Err("unterminated string".into())
    }

    fn number(&mut self) -> Result<usize, String> {
        self.0 = self.0.trim_start();
        let end = self.0.bytes().take_while(u8::is_ascii_digit).count();
        let n = self.0[..end].parse().map_err(|_| "invalid byte offset")?;
        self.0 = &self.0[end..];
        Ok(n)
    }

    fn field(&mut self, key: &str, first: bool) -> Result<(), String> {
        if !first {
            self.expect(",")?;
        }
        if self.string()? != key {
            return Err(format!("expected field {key}"));
        }
        self.expect(":")
    }

    fn array<T>(
        &mut self,
        item: impl Fn(&mut Self) -> Result<T, String>,
    ) -> Result<Vec<T>, String> {
        self.expect("[")?;
        let mut items = Vec::new();
        if self.take("]") {
            return Ok(items);
        }
        loop {
            items.push(item(self)?);
            if self.take("]") {
                return Ok(items);
            }
            self.expect(",")?;
        }
    }

    fn offsets<const N: usize>(&mut self) -> Result<([usize; N], String), String> {
        self.expect("[")?;
        let mut offsets = [0; N];
        for value in &mut offsets {
            *value = self.number()?;
            self.expect(",")?;
        }
        let label = self.string()?;
        self.expect("]")?;
        Ok((offsets, label))
    }

    fn case(&mut self) -> Result<Case, String> {
        self.expect("{")?;
        self.field("id", true)?;
        let id = self.string()?;
        self.field("lang", false)?;
        let lang = self.string()?;
        self.field("category", false)?;
        let category = self.string()?;
        self.field("text", false)?;
        let text = self.string()?;
        self.field("nodes", false)?;
        let nodes = unique(self.array(|r| r.offsets().map(|([a, b], label)| (a, b, label)))?)?;
        self.field("relations", false)?;
        let relations =
            unique(self.array(|r| r.offsets().map(|([a, b, c, d], label)| (a, b, c, d, label)))?)?;
        self.expect("}")?;
        let spans: BTreeSet<_> = nodes.iter().map(|&(a, b, _)| (a, b)).collect();
        if spans
            .iter()
            .any(|&(a, b)| a >= b || text.get(a..b).is_none())
            || relations
                .iter()
                .any(|&(a, b, c, d, _)| !spans.contains(&(a, b)) || !spans.contains(&(c, d)))
        {
            return Err(format!("{id}: invalid UTF-8 span or missing endpoint"));
        }
        Ok(Case {
            id,
            lang,
            category,
            text,
            nodes,
            relations,
        })
    }
}

fn unique<T: Ord + Debug>(values: Vec<T>) -> Result<BTreeSet<T>, String> {
    let len = values.len();
    let set: BTreeSet<_> = values.into_iter().collect();
    if set.len() != len {
        return Err("duplicate annotation".into());
    }
    Ok(set)
}

pub fn read(input: &str) -> Result<Vec<Case>, String> {
    let mut reader = Reader(input);
    let cases = reader.array(Reader::case)?;
    if !reader.0.trim().is_empty() {
        return Err("trailing fixture content".into());
    }
    unique(cases.iter().map(|case| &case.id).collect())?;
    Ok(cases)
}
