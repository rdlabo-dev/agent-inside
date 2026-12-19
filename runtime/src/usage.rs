use bigdecimal::BigDecimal;
use serde_json::Value;

use crate::{
    billing::{count, price},
    limits::{self, MAX, sum},
};

#[derive(Clone, Default)]
pub struct Usage {
    tokens: Option<u64>,
    input: Option<u64>,
    output: Option<u64>,
    known_tokens: u64,
    known_cost: BigDecimal,
    unpriced: bool,
    pub attempts: Vec<Value>,
    pub rates: Value,
    limit: Option<u64>,
}

impl Usage {
    pub fn new() -> Self {
        Self {
            tokens: Some(0),
            input: Some(0),
            output: Some(0),
            ..Default::default()
        }
    }

    pub fn limit(&mut self, limit: u64) -> Result<(), &'static str> {
        if limit > MAX {
            return Err("invalid token limit");
        }
        self.limit = Some(self.limit.map_or(limit, |n| n.min(limit)));
        Ok(())
    }

    pub fn record(
        &mut self,
        stage: &str,
        tokens: Option<u64>,
        charge: &Value,
    ) -> Result<(), &'static str> {
        self.known_tokens =
            sum(Some(self.known_tokens), Some(tokens.unwrap_or(0))).ok_or("invalid token count")?;
        self.tokens =
            limits::complete(self.known_tokens, self.tokens.is_none() || tokens.is_none());
        let input = count(&charge["inputTokens"]);
        let output = count(&charge["outputTokens"]);
        // A missing breakdown never invalidates a separately reported total or price.
        self.input = sum(self.input, input);
        self.output = sum(self.output, output);
        let cost = price(charge, &self.rates[stage], input, output);
        if let Some(n) = &cost {
            self.known_cost += n;
        } else {
            self.unpriced = true;
        }
        self.attempts.push(serde_json::json!({"stage":stage,"tokens":tokens,"usd":cost.map(|n|n.normalized().to_plain_string())}));
        Ok(())
    }

    // Malformed or interrupted responses can contain a charge even when
    // their token total is incomplete. Never coerce an invalid count to zero.
    pub fn record_partial(&mut self, stage: &str, receipt: &Value) {
        let tokens = receipt["tokens"]
            .as_u64()
            .filter(|n| *n <= MAX - self.known_tokens);
        // The filtered count always fits the remaining safe-integer range.
        self.record(stage, tokens, &receipt["charge"])
            .expect("bounded token total");
    }

    pub fn exhausted(&self) -> bool {
        limits::exhausted(self.tokens, self.limit)
    }

    pub fn summary(&self) -> Value {
        serde_json::json!({
            "inputTokens": self.input,
            "outputTokens": self.output,
            "totalTokens": self.tokens,
            "cost": self.cost(),
        })
    }

    fn cost(&self) -> Option<f64> {
        if self.unpriced {
            return None;
        }
        self.known_cost
            .to_string()
            .parse::<f64>()
            .ok()
            .filter(|n| n.is_finite())
    }
}
