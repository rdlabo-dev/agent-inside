use std::{
    alloc::{Layout, alloc_zeroed, dealloc},
    cell::RefCell,
    fmt::Write,
    ptr,
};

use crate::ParseResult;

thread_local! {
    static RESULT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

/// Allocates a zero-filled input buffer. Free it with the same length.
#[unsafe(no_mangle)]
pub extern "C" fn spg_alloc(len: usize) -> *mut u8 {
    if len == 0 {
        return ptr::null_mut();
    }
    Layout::array::<u8>(len).map_or(ptr::null_mut(), |layout| unsafe { alloc_zeroed(layout) })
}

/// # Safety
/// Use a live pointer and its original length from `spg_alloc`, exactly once.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn spg_dealloc(pointer: *mut u8, len: usize) {
    if !pointer.is_null()
        && len != 0
        && let Ok(layout) = Layout::array::<u8>(len)
    {
        unsafe { dealloc(pointer, layout) };
    }
}

/// Returns 0 on success and 1 for invalid input. Invalid input clears the result.
///
/// # Safety
/// A nonnull pointer must be a live `spg_alloc` allocation with at least
/// `len` initialized bytes. The caller must not mutate input during parsing.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn spg_parse(pointer: *const u8, len: usize) -> u32 {
    RESULT.with(|result| {
        let mut result = result.borrow_mut();
        result.clear();
        let bytes = if len == 0 {
            &[]
        } else if pointer.is_null() || len > isize::MAX as usize {
            return 1;
        } else {
            unsafe { core::slice::from_raw_parts(pointer, len) }
        };
        let Ok(source) = core::str::from_utf8(bytes) else {
            return 1;
        };
        *result = json(&crate::parse(source)).into_bytes();
        0
    })
}

/// The returned pointer is read-only and valid until the next parse call.
#[unsafe(no_mangle)]
pub extern "C" fn spg_result_ptr() -> *const u8 {
    RESULT.with(|result| result.borrow().as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn spg_result_len() -> usize {
    RESULT.with(|result| result.borrow().len())
}

fn json(graph: &ParseResult<'_>) -> String {
    let mut out = String::new();
    let _ = write!(out, "{{\"abstained\":{},\"nodes\":[", graph.abstained);
    for (i, node) in graph.nodes.iter().enumerate() {
        if i != 0 {
            out.push(',');
        }
        let _ = write!(
            out,
            "{{\"id\":{},\"kind\":\"{:?}\",\"span\":{{\"start\":{},\"end\":{}}},\"value\":",
            node.id, node.kind, node.span.start, node.span.end
        );
        if let Some(value) = node.value {
            let _ = write!(out, "{value}");
        } else {
            out.push_str("null");
        }
        out.push('}');
    }
    out.push_str("],\"relations\":[");
    for (i, relation) in graph.relations.iter().enumerate() {
        if i != 0 {
            out.push(',');
        }
        let _ = write!(
            out,
            "{{\"head\":{},\"dep\":{},\"kind\":\"{:?}\"}}",
            relation.head, relation.dep, relation.kind
        );
    }
    out.push_str("]}");
    out
}
