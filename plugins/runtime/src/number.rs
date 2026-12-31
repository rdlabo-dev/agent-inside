use crate::types::Number;
use alloc::string::{String, ToString};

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
        let raw = self.raw.to_string();
        if self.raw == 0 {
            return raw;
        }
        let point = raw.len() as i64 - i64::from(self.places);
        crate::decimal::render(raw.trim_end_matches('0'), point)
    }
}
