// The binding measures escaped UTF-8 including one delimiter per turn.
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
        assert!(!admit(false, 2, 1));
        assert!(!admit(true, 2, 2));
        assert!(admit(true, 2, 1));
    }
}
