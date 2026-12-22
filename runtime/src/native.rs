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

unsafe fn bytes<'a>(data: *const c_char, len: usize) -> &'a [u8] {
    if data.is_null() || len > isize::MAX as usize {
        return &[];
    }
    unsafe { slice::from_raw_parts(data.cast(), len) }
}

unsafe fn input<'a>(data: *const c_char, len: usize) -> &'a str {
    str::from_utf8(unsafe { bytes(data, len) }).unwrap_or("")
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
    Turn::limit_reason(
        question,
        request,
        (!used.is_nan()).then_some(used),
        (!budget.is_nan()).then_some(budget),
    )
    .is_none()
}

// All borrowed string results use the same handle-owned output buffer.
macro_rules! text_export {
    ($name:ident, $method:ident) => {
        #[unsafe(no_mangle)]
        unsafe extern "C" fn $name(
            handle: *mut Handle,
            data: *const c_char,
            len: usize,
        ) -> *const c_char {
            let Some(handle) = (unsafe { handle.as_mut() }) else {
                return ptr::null();
            };
            handle.reply(Turn::$method(unsafe { input(data, len) }).into())
        }
    };
}

text_export!(turn_catalog, catalog);
text_export!(turn_direct_catalog, direct_catalog);
text_export!(turn_public_preview, public_preview);
text_export!(turn_review_context, review_context);
text_export!(turn_review_choice, review_choice);
text_export!(turn_media_type, media_type);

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
extern "C" fn turn_body_limit() -> usize {
    Turn::body_limit()
}

#[unsafe(no_mangle)]
unsafe extern "C" fn turn_chat_request(
    handle: *mut Handle,
    data: *const c_char,
    len: usize,
    model: bool,
    storage: bool,
    actions: bool,
) -> *const c_char {
    let Some(handle) = (unsafe { handle.as_mut() }) else {
        return ptr::null();
    };
    handle.reply(Turn::chat_request(
        unsafe { bytes(data, len) },
        model,
        storage,
        actions,
    ))
}

#[unsafe(no_mangle)]
unsafe extern "C" fn turn_chat_status(data: *const c_char, len: usize) -> u16 {
    Turn::chat_status(unsafe { input(data, len) })
}

#[unsafe(no_mangle)]
unsafe extern "C" fn turn_valid_filename(data: *const c_char, len: usize) -> bool {
    Turn::valid_filename(unsafe { input(data, len) })
}

#[unsafe(no_mangle)]
unsafe extern "C" fn turn_stream(data: *const c_char, len: usize) -> i32 {
    Turn::stream(unsafe { input(data, len) }).map_or(-1, i32::from)
}

#[unsafe(no_mangle)]
extern "C" fn turn_accepts_files(text_only: bool, has_tools: bool, reviewing: bool) -> bool {
    Turn::accepts_files(text_only, has_tools, reviewing)
}
