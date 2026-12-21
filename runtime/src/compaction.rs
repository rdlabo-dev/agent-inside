// The binding supplies escaped UTF-8 sizes including one delimiter per turn.
pub const MAX_TURNS: usize = 8;
pub const BATCH_BYTES: usize = 12288;

pub fn batch_length(sizes: &[usize]) -> usize {
    let mut bytes: usize = 0;
    let mut length = 0;
    for size in sizes.iter().take(MAX_TURNS) {
        bytes = bytes.saturating_add(*size);
        // An oversized first turn is split by the host at code point boundaries.
        if length > 0 && bytes > BATCH_BYTES {
            break;
        }
        length += 1;
        if bytes >= BATCH_BYTES {
            break;
        }
    }
    if sizes.len() >= 6 || bytes >= 4096 {
        length
    } else {
        0
    }
}

pub fn admit(advanced: bool, before: usize, after: usize) -> bool {
    advanced && after < before
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn complete_turns_or_one_oversized_turn() {
        assert_eq!(batch_length(&[1; 5]), 0);
        assert_eq!(batch_length(&[1; 6]), 6);
        assert_eq!(batch_length(&[1; 9]), 8);
        assert_eq!(batch_length(&[4096]), 1);
        assert_eq!(batch_length(&[4096, 8192]), 2);
        assert_eq!(batch_length(&[4096, 8193]), 1);
        assert_eq!(batch_length(&[12289, 1]), 1);
        assert!(!admit(false, 2, 1));
        assert!(!admit(true, 2, 2));
        assert!(admit(true, 2, 1));
    }
}
