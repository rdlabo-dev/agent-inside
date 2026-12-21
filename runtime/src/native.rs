// Private C ABI for the Swift and JNI probes. See test/native/turn.h for ownership.
use super::{Turn, start};
use std::ffi::{CString, c_char};
use std::{ptr, slice, str};

pub struct TurnHandle {
    turn: Turn,
    output: CString,
}

// The host supplies a readable UTF-8 span for the duration of this call.
// Treat invalid UTF-8 as malformed JSON so step_json closes the turn.
unsafe fn input<'a>(data: *const c_char, length: usize) -> &'a str {
    if data.is_null() || length > isize::MAX as usize {
        return "";
    }
    str::from_utf8(unsafe { slice::from_raw_parts(data.cast(), length) }).unwrap_or("")
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn turn_open(
    steps: u32,
    data: *const c_char,
    length: usize,
) -> *mut TurnHandle {
    open(start(steps, unsafe { input(data, length) }))
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn turn_configured(
    limits: *const c_char,
    limits_len: usize,
    catalog: *const c_char,
    catalog_len: usize,
    watch: bool,
) -> *mut TurnHandle {
    let mut turn = Turn::configured(unsafe { input(limits, limits_len) }, unsafe {
        input(catalog, catalog_len)
    });
    if watch && let Ok(t) = &mut turn {
        t.events = Some(Default::default());
    }
    open(turn)
}

fn open(result: Result<Turn, &'static str>) -> *mut TurnHandle {
    let Ok(turn) = result else {
        return ptr::null_mut();
    };
    Box::into_raw(Box::new(TurnHandle {
        turn,
        output: CString::default(),
    }))
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn turn_retain_statements(
    handle: *mut TurnHandle,
    data: *const c_char,
    length: usize,
) -> *const c_char {
    let Some(handle) = (unsafe { handle.as_mut() }) else {
        return ptr::null();
    };
    match super::handoff::retain(unsafe { input(data, length) }) {
        Some(json) => output(handle, json),
        None => ptr::null(),
    }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn turn_step(
    handle: *mut TurnHandle,
    data: *const c_char,
    length: usize,
) -> *const c_char {
    // Only the owner calls step, and the handle remains live until close.
    let Some(handle) = (unsafe { handle.as_mut() }) else {
        return ptr::null();
    };
    let Ok(reply) = handle.turn.step_json(unsafe { input(data, length) }) else {
        return ptr::null();
    };
    output(handle, reply)
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn turn_can_classify(handle: *const TurnHandle) -> bool {
    unsafe { handle.as_ref() }.is_some_and(|h| h.turn.can_classify())
}

// Automatic routing is optional. Explicit callbacks use turn_can_classify.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn turn_auto_classify(
    handle: *const TurnHandle,
    single_model: bool,
    public_output: bool,
    steered: bool,
) -> bool {
    let Some(handle) = (unsafe { handle.as_ref() }) else {
        return false;
    };
    if !handle.turn.can_classify() {
        return false;
    }
    let tools = &handle.turn.catalog;
    let reads = tools.iter().filter(|t| t.kind == super::Kind::Read).count();
    let keep = super::engine::comparable_reads(reads == tools.len(), reads, public_output);
    super::engine::classify_turn(true, single_model, reads > 0, keep, steered)
}

#[unsafe(no_mangle)]
pub extern "C" fn turn_policy() -> *const c_char {
    static POLICY: std::sync::LazyLock<CString> = std::sync::LazyLock::new(|| {
        let prompts: serde_json::Value =
            serde_json::from_str(include_str!("prompts.json")).unwrap();
        let mut policy = super::policy::host_policy();
        for key in ["classification", "handoff"] {
            policy[key] = prompts[key].clone();
        }
        CString::new(policy.to_string()).unwrap()
    });
    POLICY.as_ptr()
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn turn_usage(handle: *mut TurnHandle) -> *const c_char {
    let Some(handle) = (unsafe { handle.as_mut() }) else {
        return ptr::null();
    };
    let mut usage = handle.turn.usage.summary();
    usage["attempts"] = serde_json::json!(handle.turn.usage.attempts);
    output(handle, usage.to_string())
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn turn_finish(
    handle: *mut TurnHandle,
    cancelled: bool,
    pending: *const c_char,
    length: usize,
) -> *const c_char {
    let Some(handle) = (unsafe { handle.as_mut() }) else {
        return ptr::null();
    };
    let receipt = (!pending.is_null()).then(|| unsafe { input(pending, length) });
    let events = handle.turn.interrupt(cancelled, receipt);
    output(handle, events)
}

fn output(handle: &mut TurnHandle, reply: String) -> *const c_char {
    let Ok(text) = CString::new(reply) else {
        return ptr::null();
    };
    handle.output = text;
    handle.output.as_ptr()
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn turn_close(handle: *mut TurnHandle) {
    if !handle.is_null() {
        // The owner hands back exactly the allocation from turn_open.
        drop(unsafe { Box::from_raw(handle) });
    }
}

#[test]
fn automatic_classification_preserves_comparable_read_choices() {
    let params = crate::tool::parameters(&[]);
    let catalog = serde_json::json!([
        {"name":"a","kind":"read","parameters":params},
        {"name":"b","kind":"read","parameters":params}
    ])
    .to_string();
    // SAFETY: the catalog lives through turn_open and the handle is closed once.
    unsafe {
        let turn = turn_open(1, catalog.as_ptr().cast(), catalog.len());
        assert!(!turn.is_null());
        assert!(!turn_auto_classify(turn, true, true, false));
        assert!(turn_auto_classify(turn, true, false, false));
        assert!(turn_can_classify(turn));
        turn_close(turn);
    }
}

#[test]
fn malformed_utf8_closes_only_the_receiving_handle() {
    let catalog = b"[]";
    let valid = br#"{"value":null}"#;
    // SAFETY: both allocations remain live and are closed exactly once.
    unsafe {
        let first = turn_open(1, catalog.as_ptr().cast(), catalog.len());
        let second = turn_open(1, catalog.as_ptr().cast(), catalog.len());
        assert!(!first.is_null() && !second.is_null());
        assert!(turn_step(first, [0xff_u8].as_ptr().cast(), 1).is_null());
        assert!(turn_step(first, valid.as_ptr().cast(), valid.len()).is_null());
        assert!(!turn_step(second, valid.as_ptr().cast(), valid.len()).is_null());
        // A failed provider receipt can still contain a known charge.
        let invalid = br#"{"value":null,"tokens":-1,"charge":{"cost":0.25}}"#;
        assert!(turn_step(second, invalid.as_ptr().cast(), invalid.len()).is_null());
        let usage = std::ffi::CStr::from_ptr(turn_usage(second));
        let summary: serde_json::Value = serde_json::from_slice(usage.to_bytes()).unwrap();
        assert_eq!(summary["cost"], 0.25);
        assert!(summary["totalTokens"].is_null());
        turn_close(first);
        turn_close(second);
    }
}
