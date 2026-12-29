//! Read-only computation on typed, public columns. Rows arrive as
//! [predicate mask, order rank, integer measure, ascending identifier rank].
#![no_std]
use core::panic::PanicInfo;

const LIMIT: usize = 1_000;
type Row = [i64; 4];
static mut DATA: [Row; LIMIT] = [[0; 4]; LIMIT];

#[panic_handler]
fn panic(_: &PanicInfo<'_>) -> ! {
    core::arch::wasm32::unreachable()
}

#[no_mangle]
pub extern "C" fn offset() -> *mut Row {
    core::ptr::addr_of_mut!(DATA).cast()
}

#[no_mangle]
pub extern "C" fn select(
    size: usize,
    mask: i64,
    any: bool,
    descending: bool,
    take: usize,
) -> usize {
    if size > LIMIT {
        return LIMIT + 1;
    }
    // This module has no imports or threads. The host owns the buffer between calls.
    let rows = unsafe { core::slice::from_raw_parts_mut(offset(), size) };
    let mut len = 0;
    for pos in 0..size {
        let bits = rows[pos][0];
        let included = if any { bits != 0 } else { bits == mask };
        if included {
            rows[len] = rows[pos];
            len += 1;
        }
    }
    rows[..len].sort_unstable_by(|a, b| {
        let cmp = a[1].cmp(&b[1]);
        (if descending { cmp.reverse() } else { cmp }).then(a[3].cmp(&b[3]))
    });
    len.min(take)
}

#[no_mangle]
pub extern "C" fn aggregate(len: usize, op: u32) -> i64 {
    if len > LIMIT {
        return i64::MIN;
    }
    let values = unsafe { core::slice::from_raw_parts(offset(), len) }
        .iter()
        .map(|row| row[2]);
    match op {
        1 => len as i64,
        2 => values.sum(),
        3 => values.min().unwrap_or(i64::MIN),
        4 => values.max().unwrap_or(i64::MIN),
        _ => i64::MIN,
    }
}
