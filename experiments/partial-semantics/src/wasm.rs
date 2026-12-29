use crate::{LIMIT, parse};
use std::cell::RefCell;

// The host fills the input span and copies the result before the next synchronous call.
thread_local! {
    static INPUT: RefCell<[u8; LIMIT]> = const { RefCell::new([0; LIMIT]) };
    static OUTPUT: RefCell<crate::types::Graph> = RefCell::default();
}

#[unsafe(no_mangle)]
pub extern "C" fn capacity() -> usize {
    LIMIT
}

#[unsafe(no_mangle)]
pub extern "C" fn input() -> *mut u8 {
    INPUT.with_borrow_mut(|buf| buf.as_mut_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn output() -> *const u32 {
    OUTPUT.with_borrow(|buf| buf.rows.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn words() -> *const u8 {
    OUTPUT.with_borrow(|buf| buf.words.as_ptr())
}
#[unsafe(no_mangle)]
pub extern "C" fn size() -> usize {
    OUTPUT.with_borrow(|buf| buf.words.len())
}

#[unsafe(no_mangle)]
pub extern "C" fn analyze(len: usize, source: u32) -> usize {
    INPUT.with_borrow(|input| {
        let Some(text) = input.get(..len).and_then(|v| str::from_utf8(v).ok()) else {
            return 0;
        };
        if source == 3 {
            return match crate::compare::compare(text) {
                Some(true) => 1,
                Some(false) => 2,
                None => 0,
            };
        }
        OUTPUT.with_borrow_mut(|out| {
            let Some(g) = parse(text, source) else {
                return 0;
            };
            *out = g;
            out.rows.len()
        })
    })
}
