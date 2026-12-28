#![no_std]
// Stream explicit dimensions. Opaque bytes are skipped at the scanner,
// only complete decimal digit sequences can start a span.
include!("numeral.rs");
#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}
#[repr(C, align(4))]
pub struct Buffer {
    text: [u8; 16400],
    edges: [[u16; 5]; 8192],
}
#[unsafe(no_mangle)]
pub static mut IO: Buffer = Buffer {
    text: [0; 16400],
    edges: [[0; 5]; 8192],
};

#[unsafe(no_mangle)]
pub extern "C" fn analyze(len: usize) -> usize {
    if len > 16384 {
        return 0;
    }
    // Synchronous, single-writer memory shared with the host.
    let b = unsafe { &mut *(&raw mut IO) };
    let s = &mut b.text;
    s[len] = 0;
    let mut i = 0;
    let mut n = 0;
    while i < len {
        let start = i;
        i = number(s, start, len);
        if i == start {
            i += 1;
            continue;
        }
        if s[i] == b'.' {
            let end = number(s, i + 1, len);
            if end > i + 1 {
                i = end;
            }
        }
        if start != 0
            && (s[start - 1].is_ascii_alphanumeric()
                || matches!(s[start - 1], b'.' | b',' | b':' | b'/' | b'#' | b'-' | b'_'))
        {
            continue;
        }
        let p = i + match (s[i], s[i + 1]) {
            (b' ' | b'\t', _) => 1,
            (0xc2, 0xa0) => 2,
            _ => 0,
        };
        let width = match (s[p], s[p + 1]) {
            (b'k', b'g' | b'm') | (b'c' | b'm', b'm') | (b'm', b'g' | b'L' | b'l' | b's') => 2,
            (b'%', _) => 1,
            (b'm' | b'g' | b'L' | b'W', _) if p > i => 1,
            _ => continue,
        };
        let end = p + width;
        let next = s[end];
        if end <= len && !(next.is_ascii_alphanumeric() || next == b'/' || next >= 128) {
            b.edges[n] = [1, start as u16, i as u16, p as u16, end as u16];
            n += 1;
        }
    }
    n
}
