use crate::types::Number;

impl Number {
    pub fn parse(s: &str) -> Option<Self> {
        let (whole, fraction) = s.split_once('.').unwrap_or((s, ""));
        if s.len() > 38
            || whole.is_empty()
            || s.ends_with('.')
            || (whole.len() > 1 && whole.starts_with('0'))
        {
            return None;
        }
        let digits = whole.bytes().chain(fraction.bytes());
        let mut raw = 0;
        for b in digits {
            if !b.is_ascii_digit() {
                return None;
            }
            raw = raw * 10 + i128::from(b - b'0');
        }
        Some(Self {
            raw,
            places: fraction.len() as i32,
        })
    }

    pub fn decimal(self) -> String {
        let places = self.places;
        if self.raw == 0 {
            return "0".to_string();
        }
        let mut text = self.raw.to_string();
        if places <= 0 {
            text.extend(std::iter::repeat_n('0', (-places) as usize));
            return text;
        }
        let places = places as usize;
        if places >= text.len() {
            text = "0".repeat(places + 1 - text.len()) + &text;
        }
        text.insert(text.len() - places, '.');
        text.trim_end_matches('0').trim_end_matches('.').to_string()
    }
}
