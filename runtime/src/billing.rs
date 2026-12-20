use bigdecimal::BigDecimal;
use serde_json::Value;

// Match Core's decimal spelling of finite provider numbers. Never parse an
// arbitrary gateway exponent directly into an unbounded decimal.
pub fn decimal(value: &Value) -> Option<BigDecimal> {
    let n = value.as_f64().filter(|n| *n >= 0.0)?;
    serde_json::to_string(&n).ok()?.parse().ok()
}

// Match Core's safe integers, including integral JSON numbers such as 4.0.
pub fn count(value: &Value) -> Option<u64> {
    crate::limits::count(value.as_f64()?)
}

pub fn reported_cost(charge: &Value) -> Option<BigDecimal> {
    let reported = &charge["cost"];
    let parsed = reported
        .as_str()
        .and_then(|s| serde_json::from_str::<Value>(s).ok());
    decimal(parsed.as_ref().unwrap_or(reported))
}

// Accept persisted non-negative decimals only. A snapshot cannot supply
// arbitrary exponents or materialize an unbounded integer.
#[cfg(target_arch = "wasm32")]
pub fn balance(value: &str, max_bytes: usize) -> Result<BigDecimal, &'static str> {
    if value.len() > max_bytes || !value.bytes().all(|c| c.is_ascii_digit() || c == b'.') {
        return Err("invalid balance");
    }
    value.parse().map_err(|_| "invalid balance")
}
