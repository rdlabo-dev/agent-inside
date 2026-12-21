// Private ABI shared by the npm and native hosts. The caller owns the text and measures its wire size.
use crate::compaction;

#[unsafe(no_mangle)]
pub extern "C" fn turn_batch_length(total: usize, measured: usize, bytes: usize) -> i32 {
    compaction::batch_length(total, measured, bytes).map_or(-1, |n| n as i32)
}

#[unsafe(no_mangle)]
pub extern "C" fn turn_summary_space(before: usize, empty: usize) -> usize {
    compaction::summary_space(before, empty)
}

#[unsafe(no_mangle)]
pub extern "C" fn turn_summary_target(available: usize) -> usize {
    compaction::summary_target(available)
}

#[unsafe(no_mangle)]
pub extern "C" fn turn_admit_checkpoint(advanced: bool, before: usize, after: usize) -> bool {
    compaction::admit(advanced, before, after)
}

// Input is a pair of ordered arrays, the prior constraints and newly approved statements.
pub fn retain(input: &str) -> Option<String> {
    let (mut prior, selected): (Vec<String>, Vec<String>) = serde_json::from_str(input).ok()?;
    if prior.len() > compaction::MAX_STATEMENTS
        || prior
            .iter()
            .any(|text| text.chars().count() > compaction::MAX_STATEMENT_LENGTH)
    {
        return None;
    }
    compaction::retain(&mut prior, selected);
    serde_json::to_string(&prior).ok()
}
