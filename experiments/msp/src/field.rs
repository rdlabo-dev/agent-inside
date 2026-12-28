// A schema definition is scoped to one already disclosed property. Its
// spelling, never the question, indicates the unit. Match the entire frame.
pub(crate) fn length_unit(word: &str) -> Option<&'static str> {
    match word {
        "mm" | "millimeters" | "millimetres" | "ミリメートル" => Some("mm"),
        "cm" | "centimeters" | "centimetres" | "センチメートル" => Some("cm"),
        "m" | "meters" | "metres" | "メートル" => Some("m"),
        "km" | "kilometers" | "kilometres" | "キロメートル" => Some("km"),
        _ => None,
    }
}

// No user-provided syntax or controls enter the generated JSON. Copy the
// complete entity, including e.g. the fact that it is the remaining portion.
fn measurement(
    entity: &str,
    unit: &str,
    modifier: &str,
    stem: &str,
    space: &str,
) -> Option<String> {
    if entity.is_empty() || !entity.chars().all(|c| c.is_alphabetic() || c == ' ') {
        return None;
    }
    let unit = length_unit(unit)?;
    let mut attrs = format!(r#""entity":"{entity}","unit":"{unit}""#);
    if !modifier.is_empty() {
        attrs.push_str(&format!(r#","modifier":"{modifier}""#));
    }
    Some(format!(
        r#"{{"meaning":{{{attrs}}},"compact":"{stem}{space}({unit})"}}"#
    ))
}

// Deliberately narrow. For unsegmented Japanese, keep a whole explicit
// relative phrase or abstain when a particle could change its scope.
fn bare(s: &str) -> bool {
    !s.is_empty()
        && s.chars()
            .all(|c| c.is_alphabetic() && !('ぁ'..='ゖ').contains(&c))
}
fn japanese(key: &str, label: &str) -> Option<String> {
    let s = label.strip_suffix('。').unwrap_or(label);
    let s = s
        .strip_prefix(key)
        .and_then(|tail| tail.trim_start().strip_prefix('は'))
        .unwrap_or(s);
    if let Some(definition) = s.strip_suffix("です") {
        if let Some(code) = definition.strip_prefix("この金額の通貨は") {
            return (code.len() == 3 && code.bytes().all(|c| c.is_ascii_uppercase()))
                .then(|| format!(r#"{{"meaning":{{"unit":"{code}"}},"compact":"通貨:{code}"}}"#));
        }
        if let Some((entity, modifier)) = definition.split_once('は') {
            let noun = modifier
                .strip_suffix("込み")
                .or_else(|| modifier.strip_suffix("抜き"))?;
            return (bare(entity)&&bare(noun)).then(|| format!(
                r#"{{"meaning":{{"entity":"{entity}","modifier":"{modifier}"}},"compact":"{entity}({modifier})"}}"#
            ));
        }
    }
    let body = ["で表す", "で表します", "で記録した値です", "で表した値です"]
        .iter()
        .find_map(|end| s.strip_suffix(end))?;
    let (stem, unit) = body.rsplit_once('を')?;
    let (entity, kind) = stem.rsplit_once('の')?;
    if entity.contains(['は', 'を', 'が', ' ']) || entity.contains("のみ") {
        return None;
    }
    let modifier = match kind {
        "全長" => "total",
        "有効長" => "usable",
        "長さ" => "",
        _ => return None,
    };
    measurement(entity, unit, modifier, stem, "")
}

fn english(key: &str, label: &str) -> Option<String> {
    let s = label.strip_suffix('.').unwrap_or(label);
    let s = s
        .strip_prefix(key)
        .and_then(|tail| tail.strip_prefix(" is "))
        .unwrap_or(s);
    let s = s
        .strip_prefix("the ")
        .or_else(|| s.strip_prefix("The "))
        .unwrap_or(s);
    let (stem, unit) = s.rsplit_once(" in ")?;
    let (kind, entity) = stem.split_once(" of ").or_else(|| {
        let (modifier, noun) = stem.strip_suffix(" length")?.split_once(' ')?;
        let kind = match modifier {
            "total" | "Total" => "total length",
            "usable" | "Usable" => "usable length",
            _ => return None,
        };
        Some((kind, noun))
    })?;
    let modifier = match kind {
        "total length" | "Total length" => "total",
        "usable length" | "Usable length" => "usable",
        "length" | "Length" => "",
        _ => return None,
    };
    let entity = entity.strip_prefix("the ").unwrap_or(entity);
    if !entity.chars().all(|c| c.is_ascii_alphabetic()) {
        return None;
    }
    measurement(entity, unit, modifier, stem, " ")
}

pub fn project(key: &str, label: &str) -> Option<String> {
    if key.is_empty()
        || key.len() + label.len() + 1 > crate::LIMIT
        || key.contains('\0')
        || label.chars().any(char::is_control)
    {
        return None;
    }
    japanese(key, label).or_else(|| english(key, label))
}
