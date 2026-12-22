use super::types::Handle;
// Private probe ABI. See test/native/turn.h for pointer ownership and lifetimes.
use super::Turn;
use std::ffi::{CString, c_char};
use std::{ptr, slice, str};

#[unsafe(no_mangle)]
extern "C" fn turn_open() -> *mut Handle {
    Box::into_raw(Box::default())
}

#[unsafe(no_mangle)]
unsafe extern "C" fn turn_close(handle: *mut Handle) {
    if !handle.is_null() {
        unsafe { drop(Box::from_raw(handle)) };
    }
}

unsafe fn input<'a>(data: *const c_char, len: usize) -> &'a str {
    if data.is_null() || len > isize::MAX as usize {
        return "";
    }
    str::from_utf8(unsafe { slice::from_raw_parts(data.cast(), len) }).unwrap_or("")
}

#[unsafe(no_mangle)]
unsafe extern "C" fn turn_step(
    handle: *mut Handle,
    data: *const c_char,
    len: usize,
) -> *const c_char {
    let Some(handle) = (unsafe { handle.as_mut() }) else {
        return ptr::null();
    };
    let reply = handle.turn.step(unsafe { input(data, len) });
    handle.reply(Some(reply))
}

impl Handle {
    fn reply(&mut self, text: Option<String>) -> *const c_char {
        let Some(output) = text.and_then(|value| CString::new(value).ok()) else {
            return ptr::null();
        };
        self.output = output;
        self.output.as_ptr()
    }
}

#[unsafe(no_mangle)]
extern "C" fn turn_allows(question: usize, request: usize, used: f64, budget: f64) -> bool {
    Turn::allows(
        question,
        request,
        (!used.is_nan()).then_some(used),
        (!budget.is_nan()).then_some(budget),
    )
}

#[unsafe(no_mangle)]
unsafe extern "C" fn turn_catalog(
    handle: *mut Handle,
    data: *const c_char,
    len: usize,
) -> *const c_char {
    let Some(handle) = (unsafe { handle.as_mut() }) else {
        return ptr::null();
    };
    handle.reply(Turn::catalog(unsafe { input(data, len) }, false))
}

#[unsafe(no_mangle)]
unsafe extern "C" fn turn_review_context(
    handle: *mut Handle,
    data: *const c_char,
    len: usize,
) -> *const c_char {
    let Some(handle) = (unsafe { handle.as_mut() }) else {
        return ptr::null();
    };
    handle.reply(Some(Turn::review_context(unsafe { input(data, len) })))
}

#[unsafe(no_mangle)]
unsafe extern "C" fn turn_describe(
    handle: *mut Handle,
    text: *const c_char,
    len: usize,
    schema: *const c_char,
    size: usize,
) -> *const c_char {
    let Some(handle) = (unsafe { handle.as_mut() }) else {
        return ptr::null();
    };
    let (text, schema) = unsafe { (input(text, len), input(schema, size)) };
    handle.reply(Some(Turn::describe(text, schema)))
}

#[unsafe(no_mangle)]
extern "C" fn turn_usage(left: f64, right: f64) -> f64 {
    Turn::usage(Some(left), Some(right)).unwrap_or(f64::NAN)
}

#[unsafe(no_mangle)]
unsafe extern "C" fn turn_media_type(
    handle: *mut Handle,
    data: *const c_char,
    len: usize,
) -> *const c_char {
    let Some(handle) = (unsafe { handle.as_mut() }) else {
        return ptr::null();
    };
    handle.reply(Turn::media_type(unsafe { input(data, len) }))
}

#[unsafe(no_mangle)]
unsafe extern "C" fn turn_stream(data: *const c_char, len: usize) -> i32 {
    Turn::stream(unsafe { input(data, len) }).map_or(-1, i32::from)
}

#[unsafe(no_mangle)]
extern "C" fn turn_accepts_files(text_only: bool, has_tools: bool, reviewing: bool) -> bool {
    Turn::accepts_files(text_only, has_tools, reviewing)
}
