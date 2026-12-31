use std::{fs, path::Path};
use syn::{
    Item, TraitItemFn,
    visit::{self, Visit},
};

struct Layout<'a>(&'a Path);

impl<'ast> Visit<'ast> for Layout<'_> {
    fn visit_item(&mut self, item: &'ast Item) {
        let definition = matches!(
            item,
            Item::Struct(_)
                | Item::Enum(_)
                | Item::Union(_)
                | Item::Type(_)
                | Item::Trait(_)
                | Item::TraitAlias(_)
        );
        if self.0.ends_with("types.rs") {
            assert!(
                definition || matches!(item, Item::Use(_)),
                "{} allows only type declarations and imports",
                self.0.display()
            );
        } else {
            assert!(
                !definition,
                "{}: move type declarations to types.rs",
                self.0.display()
            );
        }
        visit::visit_item(self, item);
    }

    fn visit_trait_item_fn(&mut self, method: &'ast TraitItemFn) {
        assert!(
            method.default.is_none(),
            "{}: move the implementation of {} out of types.rs",
            self.0.display(),
            method.sig.ident
        );
    }
}

fn check_dir(dir: &Path) {
    for entry in fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            if !path.ends_with("target") && !path.ends_with("dist") {
                check_dir(&path);
            }
        } else if path.extension().is_some_and(|ext| ext == "rs") {
            let source = fs::read_to_string(&path).unwrap();
            Layout(&path).visit_file(&syn::parse_file(&source).unwrap());
        }
    }
}

#[test]
fn separate_types_from_implementations() {
    check_dir(Path::new("src"));

    let plugins = Path::new("../plugins");
    let host = plugins.join("runtime/src");
    if host.is_dir() {
        check_dir(&host);
    }
    for group in ["calculators", "test"] {
        let dir = plugins.join(group);
        if !dir.is_dir() {
            continue;
        }
        for entry in fs::read_dir(dir).unwrap() {
            let runtime = entry.unwrap().path().join("runtime");
            if runtime.is_dir() {
                check_dir(&runtime);
            }
        }
    }
}
