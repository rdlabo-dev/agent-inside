use std::cmp::Ordering;

// Compare two already-bound values in integer millionths of a common unit.
// Questions about which field, row or entity to compare are handled before this point.
fn measure(unit: &str) -> (&str, u64) {
    match unit {
        "mm" => ("length", 1),
        "cm" => ("length", 10),
        "m" => ("length", 1000),
        "km" => ("length", 1_000_000),
        "mg" => ("mass", 1),
        "g" => ("mass", 1000),
        "kg" => ("mass", 1_000_000),
        "mL" => ("volume", 1),
        "L" => ("volume", 1000),
        "ms" => ("duration", 1),
        "s" => ("duration", 1000),
        "min" => ("duration", 60_000),
        "h" => ("duration", 3_600_000),
        "Wh" => ("energy", 1),
        "kWh" => ("energy", 1000),
        _ => (unit, 1),
    }
}

fn scaled(text: &str, scale: u64) -> Option<u64> {
    let (n, frac) = text.split_once('.').unwrap_or((text, ""));
    if n.is_empty() || text.ends_with('.') || frac.len() > 6 {
        return None;
    }
    let mut value = 0u64;
    for d in n.bytes().chain(frac.bytes()) {
        if !d.is_ascii_digit() {
            return None;
        }
        value = value.checked_mul(10)?.checked_add((d - b'0') as u64)?;
    }
    value
        .checked_mul(10u64.pow((6 - frac.len()) as u32))?
        .checked_mul(scale)
}

fn clock(v: &str) -> Option<u32> {
    let (h, m) = v.split_once(':')?;
    if h.len() != 2 || m.len() != 2 || !h.bytes().chain(m.bytes()).all(|d| d.is_ascii_digit()) {
        return None;
    }
    let h: u32 = h.parse().ok()?;
    let m: u32 = m.parse().ok()?;
    (h < 24 && m < 60).then_some(60 * h + m)
}

pub fn compare(request: &str) -> Option<bool> {
    let mut parts = request.split('\0');
    let actual = parts.next()?;
    let unit = parts.next()?;
    let op = parts.next()?;
    let bound = parts.next()?;
    let target = parts.next()?;
    if unit.is_empty() || target.is_empty() || parts.next().is_some() {
        return None;
    }
    let (a, p) = measure(unit);
    let (b, q) = measure(target);
    if a != b {
        return None;
    }
    let order = if a == "clock" {
        clock(actual)?.cmp(&clock(bound)?)
    } else {
        scaled(actual, p)?.cmp(&scaled(bound, q)?)
    };
    Some(match op {
        "eq" => order == Ordering::Equal,
        "gte" => order != Ordering::Less,
        "lte" => order != Ordering::Greater,
        "gt" => order == Ordering::Greater,
        "lt" => order == Ordering::Less,
        _ => return None,
    })
}
#[cfg(test)]
mod tests {
    use super::compare;
    #[test]
    fn preserves_exact_boundaries_and_rejects_unknown_quantities() {
        let check = |v: [&str; 5]| compare(&v.join("\0"));
        assert_eq!(check(["0.000001", "km", "eq", "1", "mm"]), Some(true));
        assert_eq!(check(["0.000001", "km", "gt", "1", "mm"]), Some(false));
        assert_eq!(
            check(["19:30", "clock", "gte", "19:00", "clock"]),
            Some(true)
        );
        for parts in [
            ["1", "kg", "eq", "1", "m"],
            ["1000000000000", "km", "gt", "1", "mm"],
            ["0.0000004", "km", "gt", "0", "mm"],
            ["12:60", "clock", "lt", "19:00", "clock"],
            ["13:00", "clock", "eq", "13:00+09:00", "clock"],
        ] {
            assert_eq!(check(parts), None);
        }
    }
}
