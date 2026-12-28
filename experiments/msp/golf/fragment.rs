#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

#[repr(C, align(4))]
pub struct Buffer {
    text: [u8; 16400],
    edges: [[u16; 5]; 3],
}

#[unsafe(no_mangle)]
pub static mut IO: Buffer = Buffer {
    text: [0; 16400],
    edges: [[0; 5]; 3],
};

fn number(s: &[u8; 16400], mut i: usize, len: usize) -> usize {
    while i < len {
        let (a, b, c) = (s[i], s[i + 1], s[i + 2]);
        i += match (a, b, c) {
            (b'0'..=b'9', _, _) => 1,
            (0xd9, 0xa0..=0xa9, _) => 2,
            (0xef, 0xbc, 0x90..=0x99)
            | (0xe0, 0xb9, 0x90..=0x99)
            | (0xe0, 0xa5 | 0xa7, 0xa6..=0xaf) => 3,
            _ => break,
        };
    }
    i
}
