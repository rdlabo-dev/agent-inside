// Single-threaded synchronous ABI. JS writes to the fixed input area, then
// copies the result before the next call. No allocator or imports in the host.
use crate::{LIMIT, Mode, parse};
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
        let mode = match level {
            1 => Mode::Numbers,
            2 => Mode::Anchors,
            3 => Mode::Graph,
            _ => return 0,
        };
        INPUT.with_borrow(|input| {
            let Some(bytes) = input.get(..len) else {
                return 0;
            };
            let Ok(text) = str::from_utf8(bytes) else {
                return 0;
            };
            let Some(graph) = parse(text, mode) else {
                return 0;
            };
            *out = graph.json();
            out.len()
        })
    })
}
