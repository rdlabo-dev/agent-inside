// The binding measures escaped UTF-8 including one delimiter per turn.
pub const RECENT_TURNS: usize = 3;
// Text limits count Unicode scalar values. Transport budgets count escaped UTF-8 bytes.
pub const MAX_SUMMARY_LENGTH: usize = 1200;
pub const MAX_STATEMENTS: usize = 8;
pub const MAX_STATEMENT_LENGTH: usize = 1024;

// A checkpoint must save at least one byte after escaping the draft.
pub fn summary_space(before: usize, empty: usize) -> usize {
    before.saturating_sub(empty).saturating_sub(1)
}

pub fn summary_target(available: usize) -> usize {
    if available == 0 {
        0
    } else {
        (available / 4).clamp(1, 900)
    }
}

// The host supplies only reviewed user statements, in transcript order.
// Repeated corrections move to the end without rewriting the original text.
pub fn retain(statements: &mut Vec<String>, candidates: Vec<String>) {
    for text in candidates {
        if !crate::engine::has_text(&text) || text.chars().count() > MAX_STATEMENT_LENGTH {
            continue;
        }
        statements.retain(|old| old != &text);
        statements.push(text);
        if statements.len() > MAX_STATEMENTS {
            statements.remove(0);
        }
    }
}

const MAX_TURNS: usize = 8;
pub const BATCH_BYTES: usize = 12288;

// None requests one more measurement. A single oversized turn is split by the host.
pub fn batch_length(total: usize, measured: usize, bytes: usize) -> Option<usize> {
    if measured < total.min(MAX_TURNS) && bytes < BATCH_BYTES {
        return None;
    }
    Some(if total < 6 && bytes < 4096 {
        0
    } else if measured > 1 && bytes > BATCH_BYTES {
        measured - 1
    } else {
        measured
    })
}

pub fn admit(advanced: bool, before: usize, after: usize) -> bool {
    advanced && after < before
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn keep_latest_verbatim_corrections_within_character_limits() {
        let mut prior = (0..MAX_STATEMENTS).map(|i| i.to_string()).collect();
        let full = "🍷".repeat(MAX_STATEMENT_LENGTH);
        retain(
            &mut prior,
            vec![
                "1".into(),
                full.clone(),
                format!("{full}!"),
                "  \u{feff}".into(),
            ],
        );
        assert_eq!(prior.len(), MAX_STATEMENTS);
        assert_eq!(prior[0], "2");
        assert_eq!(prior[MAX_STATEMENTS - 2], "1");
        assert_eq!(prior.last(), Some(&full));
    }

    #[test]
    fn complete_turns_or_one_oversized_turn() {
        assert_eq!(batch_length(5, 5, 4095), Some(0));
        assert_eq!(batch_length(6, 6, 6), Some(6));
        assert_eq!(batch_length(9, 7, 7), None);
        assert_eq!(batch_length(9, 8, 8), Some(8));
        assert_eq!(batch_length(1, 1, 4096), Some(1));
        assert_eq!(batch_length(3, 2, 12288), Some(2));
        assert_eq!(batch_length(3, 2, 12289), Some(1));
        assert_eq!(batch_length(3, 1, 12289), Some(1));
    }

    #[test]
    fn only_advance_with_smaller_handoffs() {
        assert_eq!(summary_space(2, 3), 0);
        assert_eq!(summary_space(2, 1), 0);
        assert_eq!(summary_space(3, 1), 1);
        assert!(!admit(false, 2, 1));
        assert!(!admit(true, 2, 2));
        assert!(admit(true, 2, 1));
    }
}
