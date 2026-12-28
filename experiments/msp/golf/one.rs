#![no_std]
// The smallest binary takes a complete decimal fragment. Output entries
// have five u16 fields (relation, number start/end, partner start/end).
include!("fragment.rs");

#[unsafe(no_mangle)]
pub extern "C" fn analyze(len: usize) -> usize {
    if len > 16384 {
        return 0;
    }
    // Synchronous API, one module per worker. JS does not retain views while
    // the function is running. The caller supplies valid UTF-8 bytes.
    let b = unsafe { &mut *(&raw mut IO) };
    let (s, out) = (&mut b.text, &mut b.edges);
    s[len] = 0;
    let mut i = 0;
    let mut cmp = 0;
    if len > 3 && s[0] == 0xe2 && s[1] == 0x89 && (s[2] == 0xa4 || s[2] == 0xa5) {
        cmp = if s[2] == 0xa5 { 3 } else { 4 };
        i = 3;
    }
    let start = i;
    i = number(s, i, len);
    if i == start {
        return 0;
    }
    if i < len && s[i] == b'.' {
        let decimal = number(s, i + 1, len);
        if decimal == i + 1 {
            return 0;
        }
        i = decimal;
    }
    let end = i;
    if s[i] == b' ' {
        i += 1;
    }
    let mut n = 0;
    if cmp != 0 {
        out[0] = [cmp, start as u16, end as u16, 0, 3];
        n = 1;
    }
    if i == len {
        return n;
    }
    if i + 3 < len && cmp == 0 && s[i..i + 3] == *b"\xe3\x80\x9c" && number(s, i + 3, len) == len {
        out[0] = [5, 0, end as u16, (i + 3) as u16, len as u16];
        return 1;
    }
    let unit = &s[i..len];
    let kind = match unit {
        b"kg" | b"cm" | b"mm" | b"km" | b"m" | b"g" | b"L" | b"mL" | b"ml" | b"mg" | b"h"
        | b"%" => 1,
        _ => return 0,
    };
    out[n] = [kind, start as u16, end as u16, i as u16, len as u16];
    n + 1
}
