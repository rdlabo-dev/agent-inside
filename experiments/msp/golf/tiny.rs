#![no_std]
include!("fragment.rs");

// One unpunctuated token. Treat non-ASCII bytes as opaque UTF-8 sequences,
// matching only full markers and delimiters. The host checks input encoding.
fn token(s: &[u8]) -> bool {
    !s.is_empty() && s.len() <= 42 && s.iter().all(|c| !c.is_ascii() || c.is_ascii_alphabetic())
}
fn trim(mut s: &[u8]) -> &[u8] {
    while s.first() == Some(&b' ') {
        s = &s[1..];
    }
    while s.last() == Some(&b' ') {
        s = &s[..s.len() - 1];
    }
    s
}
fn marker(text: &[u8], before: bool) -> u16 {
    let mut table = include_bytes!("../dist/bounds.bin").as_slice();
    while let Some((&len, data)) = table.split_first() {
        let (key, rest) = data.split_at(len as usize);
        if (key[0] < 5) == before && &key[1..] == text {
            return (if before { key[0] } else { key[0] - 2 }) as u16;
        }
        table = rest;
    }
    0
}

fn unit(s: &[u8]) -> (u8, usize) {
    let mut table = include_bytes!("../dist/units.bin").as_slice();
    while let Some((&len, data)) = table.split_first() {
        let (key, rest) = data.split_at(len as usize);
        let affix = &key[1..];
        if s.starts_with(affix)
            && (key[0] != b'u' || s.len() == affix.len())
            && (key[0] != b'v' || !s.get(affix.len()).is_some_and(u8::is_ascii_alphabetic))
        {
            return (key[0], affix.len());
        }
        table = rest;
    }
    (0, 0)
}

#[unsafe(no_mangle)]
pub extern "C" fn analyze(len: usize) -> usize {
    if len == 0 || len > 16384 {
        return 0;
    }
    // Synchronous single-worker buffer contract, shared with one.rs.
    let b = unsafe { &mut *(&raw mut IO) };
    let s = &mut b.text;
    s[len] = 0;
    let mut a = 0;
    while a < len && number(s, a, len) == a {
        a += 1
    }
    if a == len {
        return 0;
    }
    let mut end = number(s, a, len);
    if end < len && s[end] == b'.' {
        let d = number(s, end + 1, len);
        if d == end + 1 {
            return 0;
        }
        end = d;
    }
    let mut left = trim(&s[..a]);
    let rest = trim(&s[end..len]);
    let base = rest.as_ptr() as usize - s.as_ptr() as usize;
    let (kind, width) = unit(rest);
    let tail = trim(&rest[width..]);
    let mut count = 0;
    let mut emit = |r, t: &[u8]| {
        let p = (t.as_ptr() as usize - s.as_ptr() as usize) as u16;
        b.edges[count] = [r, a as u16, end as u16, p, p + t.len() as u16];
        count += 1;
    };
    if left.is_empty()
        && rest.starts_with("〜".as_bytes())
        && base + 3 < len
        && number(s, base + 3, len) == len
    {
        emit(5, &rest[3..]);
        return count;
    }
    if left.is_empty() && !tail.is_empty() {
        let post = marker(tail, false);
        if post != 0 {
            if width > 0 {
                emit(1, &rest[..width]);
            }
            emit(post, tail);
            return count;
        }
    }
    if !tail.is_empty() && !left.is_empty() {
        return 0;
    }
    if !left.is_empty() {
        let before = marker(left, true);
        if before != 0 {
            emit(before, left);
        } else {
            let mut explicit = false;
            for sep in [":", "：", "×"] {
                if let Some(name) = left.strip_suffix(sep.as_bytes()) {
                    left = trim(name);
                    explicit = true;
                    break;
                }
            }
            if !token(left) || (!explicit && (left.is_ascii() || kind == 0)) {
                return 0;
            }
            emit(2, left);
        }
    }
    if width > 0 {
        let mut target = tail;
        if kind == b'j' {
            if let Some(head) = tail.strip_prefix("の".as_bytes()) {
                target = head.strip_suffix("がいる".as_bytes()).unwrap_or(head);
                // A script change may be an internal phrase boundary.
                if target.first().is_some_and(|x| *x >= 0xe4) && target.contains(&0xe3) {
                    target = &[];
                }
            } else {
                target = &[];
            }
        } else if kind == b'c' && tail.len() > 9 {
            return 0;
        }
        emit(1, &rest[..width]);
        if matches!(kind, b'c' | b'v' | b'j') && token(target) {
            emit(2, target);
        }
    } else if base > end && token(rest) {
        emit(2, rest);
    }
    count
}
