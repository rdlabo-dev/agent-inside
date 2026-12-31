//! Compile exactly one calculator into each distribution.
use std::{env, fs, path::PathBuf};

fn main() {
    // The calculators iterate over bounded readings and do not recurse.
    if env::var("CARGO_CFG_TARGET_ARCH").as_deref() == Ok("wasm32") {
        println!("cargo:rustc-cdylib-link-arg=-zstack-size=65536");
    }
    println!("cargo:rerun-if-env-changed=AGENT_INSIDE_CALCULATOR");
    let src = PathBuf::from(
        env::var_os("AGENT_INSIDE_CALCULATOR")
            .expect("select one calculator with npm run build:plugin -- <name>"),
    );
    println!("cargo:rerun-if-changed={}", src.display());
    let module = src.join("mod.rs");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    fs::write(
        out.join("calculator.rs"),
        format!("#[path = {module:?}] mod calculator;\n"),
    )
    .unwrap();
}
