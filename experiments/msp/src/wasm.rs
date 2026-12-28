// Single-threaded synchronous ABI. JS writes to the fixed input area, then
// copies the result before the next call. No allocator or imports in the host.
use crate::LIMIT;
#[cfg(feature = "graph")]
use crate::{Mode, parse};
use std::cell::RefCell;

thread_local! {
    static INPUT: RefCell<[u8; LIMIT]> = const { RefCell::new([0; LIMIT]) };
    static RESULT: RefCell<String> = const { RefCell::new(String::new()) };
}

#[unsafe(no_mangle)]
pub extern "C" fn capacity() -> usize {
    LIMIT
}

#[unsafe(no_mangle)]
pub extern "C" fn input() -> *mut u8 {
    INPUT.with_borrow_mut(|input| input.as_mut_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn output() -> *const u8 {
    RESULT.with_borrow(|text| text.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn analyze(len: usize, level: usize) -> usize {
    RESULT.with_borrow_mut(|out| {
        out.clear();
        INPUT.with_borrow(|input| {
            let Some(bytes) = input.get(..len) else {
                return 0;
            };
            let Ok(text) = str::from_utf8(bytes) else {
                return 0;
            };
            let result = match level {
                4 => text
                    .split_once('\0')
                    .and_then(|(key, label)| crate::field::project(key, label)),
                5 => {
                    let mut args = text.splitn(3, '\0');
                    match (args.next(), args.next(), args.next()) {
                        (Some(value), Some(unit), Some(rule)) => {
                            crate::length::compare(value, unit, rule)
                        }
                        _ => None,
                    }
                }
                #[cfg(feature = "graph")]
                1..=3 => {
                    let mode = match level {
                        1 => Mode::Numbers,
                        2 => Mode::Anchors,
                        _ => Mode::Graph,
                    };
                    parse(text, mode).map(|g| g.json())
                }
                #[cfg(feature = "equation")]
                6 => text
                    .split_once('\0')
                    .and_then(|(question, unit)| crate::length::equation(question, unit))
                    .map(|equation| format!(r#""{equation}""#)),
                _ => return 0,
            };
            *out = result.unwrap_or_else(|| "null".into());
            out.len()
        })
    })
}

#[cfg(feature = "equation")]
#[unsafe(no_mangle)]
pub extern "C" fn equations() -> bool {
    true
}
