// Isolated measurement ABI. One caller, no reentry during scan.
#![no_std]
#[cfg(not(empty))]
extern crate semantic_golf;
#[panic_handler]
fn stop(_: &core::panic::PanicInfo) -> ! {
    #[cfg(target_arch = "wasm32")]
    core::arch::wasm32::unreachable();
    #[cfg(not(target_arch = "wasm32"))]
    loop {
        core::hint::spin_loop()
    }
}
#[no_mangle]
pub static mut INPUT: [u8; 65536] = [0; 65536];
extern "C" {
    fn emit(k: *const u8, n: usize, a: usize, b: usize, c: usize, d: usize);
}
#[no_mangle]
pub unsafe extern "C" fn scan(n: usize, stage: u8) -> bool {
    if n > 65536 {
        return false;
    }
    let bytes = core::slice::from_raw_parts(core::ptr::addr_of!(INPUT).cast::<u8>(), n);
    let Ok(s) = core::str::from_utf8(bytes) else {
        return false;
    };
    let _ = stage;
    #[allow(unused_mut)]
    let mut send = |k: &str, a, b, c, d| emit(k.as_ptr(), k.len(), a, b, c, d);
    #[cfg(empty)]
    send(s, 0, n, 0, stage as usize);
    #[cfg(golf)]
    semantic_golf::golf::scan(s, &mut send);
    #[cfg(all(not(empty), not(golf)))]
    semantic_golf::parse(s, stage, &mut send);
    true
}
