//! Compile exactly one calculator into each distribution.
use std::{env, fs, path::PathBuf};

fn main() {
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
