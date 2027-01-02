use crate::types::Number;
use alloc::string::String;

impl Number {
    // Reuse the validated digits for power-of-ten conversions.
    pub fn shifted_digits(self, value: &str) -> String {
        let mut digits = String::from(value);
        digits.retain(|c| c != '.');
        let digits = digits.trim_start_matches('0');
        if digits.is_empty() {
            return String::from("0");
        }
        crate::decimal::render(
            digits.trim_end_matches('0'),
            digits.len() as i64 - i64::from(self.places),
        )
    }

    pub fn parse(s: &str) -> Option<Self> {
        let (whole, fraction) = crate::unit::split_first(s, ".").unwrap_or((s, ""));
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
        if self.raw == 0 {
            return String::from("0");
        }
        // A signed 128-bit integer has at most 39 decimal digits.
        let mut raw = String::with_capacity(39);
        let mut magnitude = self.raw.unsigned_abs();
        while magnitude > 0 {
            raw.insert(0, (b'0' + (magnitude % 10) as u8) as char);
            magnitude /= 10;
        }
        if self.raw < 0 {
            raw.insert(0, '-');
        }
        let point = raw.len() as i64 - i64::from(self.places);
        crate::decimal::render(raw.trim_end_matches('0'), point)
    }
}
