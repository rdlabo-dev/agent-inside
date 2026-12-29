use crate::types::{Label, Span, Term};

pub fn western(ch: char) -> bool {
    ch.is_ascii_alphanumeric()
        || ch == '_'
        || matches!(ch,'À'..='Ö'|'Ø'..='ö'|'ø'..='ÿ'|'\u{300}'..='\u{36f}')
}

pub fn han(ch: char) -> bool {
    matches!(ch,'㐀'..='鿿'|'々'|'ァ'..='ヺ'|'ー'|'𠀀'..='𪛟')
}

fn boundary(text: &str, word: &str, i: usize) -> bool {
    (!word.starts_with(western) || !text[..i].ends_with(western))
        && (!word.ends_with(western) || !text[i + word.len()..].starts_with(western))
}

// Index only the low byte of each scalar. Collisions still go through the exact search.
pub fn finder(text: &str) -> impl Fn(&str) -> Option<Span> + '_ {
    fn bit(c: char) -> (usize, u64) {
        let low = c as u8;
        ((low >> 6) as usize, 1 << (low & 63))
    }
    let mut seen = [0u64; 4];
    for c in text.chars() {
        let (i, mask) = bit(c);
        seen[i] |= mask;
    }
    move |word| {
        let (i, mask) = bit(word.chars().next()?);
        if seen[i] & mask == 0 {
            return None;
        }
        find(text, word)
    }
}

fn find(text: &str, word: &str) -> Option<Span> {
    // Most clauses are short. Check the first UTF-8 byte before any boundary work.
    let first = *word.as_bytes().first()?;
    let last = text.len().checked_sub(word.len())?;
    for i in 0..=last {
        if text.as_bytes()[i] == first
            && text.as_bytes()[i..].starts_with(word.as_bytes())
            && boundary(text, word, i)
        {
            return Some(i..i + word.len());
        }
    }
    None
}

pub fn first(text: &str, terms: &[Term]) -> Option<(Span, Label)> {
    let find = finder(text);
    terms
        .iter()
        .filter_map(|&(w, v)| Some((find(w)?, v)))
        .min_by_key(|(at, _)| (at.start, usize::MAX - at.end))
}

pub fn prefix(text: &str, list: &[Term]) -> Option<(usize, Label)> {
    list.iter()
        .filter(|(w, _)| text.starts_with(*w) && boundary(text, w, 0))
        .max_by_key(|(w, _)| w.len())
        .map(|(w, v)| (w.len(), *v))
}

pub fn suffix(text: &str, list: &[Term]) -> Option<(usize, Label)> {
    list.iter()
        .filter(|(w, _)| text.ends_with(*w) && boundary(text, w, text.len() - w.len()))
        .max_by_key(|(w, _)| w.len())
        .map(|(w, v)| (w.len(), *v))
}

pub fn contains(text: &str, list: &[&str]) -> bool {
    let find = finder(text);
    list.iter().any(|s| find(s).is_some())
}

pub fn trimmed(text: &str) -> &str {
    text.trim_matches([' ', '\t', '\n', '\r', '　'])
}
