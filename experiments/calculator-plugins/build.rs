//! Compile the reviewed source tree into a fixed list. No runtime discovery.
use std::{env, fs, path::Path};

fn main() {
    println!("cargo:rerun-if-changed=plugins");
    let root = env::var("CARGO_MANIFEST_DIR").unwrap();
    let dir = Path::new(&root).join("plugins");
    let mut ids = Vec::new();
    for entry in fs::read_dir(&dir).unwrap() {
        let entry = entry.unwrap();
        if entry.file_type().unwrap().is_dir() {
            let id = entry.file_name().into_string().unwrap();
            let (name, version) = id.split_once('@').expect("expected name@version");
            assert!(
                !name.is_empty()
                    && name
                        .bytes()
                        .all(|b| b.is_ascii_lowercase() || b == b'-' || b.is_ascii_digit())
            );
            assert!(
                !version.starts_with('0')
                    && version.parse::<u32>().is_ok()
                    && version.bytes().all(|b| b.is_ascii_digit())
            );
            ids.push(id);
        }
    }
    ids.sort();
    let mut modules = String::new();
    let mut entries = String::new();
    for (i, id) in ids.iter().enumerate() {
        let path = dir.join(id).join("mod.rs");
        modules.push_str(&format!("#[path = {path:?}] mod plugin_{i};\n"));
        entries.push_str(&format!(
            "Plugin {{ id: {id:?}, calculate: plugin_{i}::calculate }},\n"
        ));
    }
    let out = env::var("OUT_DIR").unwrap();
    fs::write(
        Path::new(&out).join("registry.rs"),
        format!("{modules}const PLUGINS: &[Plugin] = &[{entries}];\n"),
    )
    .unwrap();
}
