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

include!("numeral.rs");
