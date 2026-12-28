#![no_std]
// Numeric anchors, explicit local markers, then adjacent heads. Recognition
// has a bounded lookback and no per-language routing.
#[path = "../src/digits.rs"]
mod digits;
#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

#[repr(C, align(4))]
pub struct Buffer {
    input: [u8; 16400],
    edges: [[u16; 5]; 16384],
}
#[unsafe(no_mangle)]
pub static mut IO: Buffer = Buffer {
    input: [0; 16400],
    edges: [[0; 5]; 16384],
};
type Span = (usize, usize);
struct Output<'a> {
    data: &'a mut [[u16; 5]],
    size: usize,
}

impl Output<'_> {
    fn emit(&mut self, r: u16, n: Span, t: Span) {
        if t.0 < t.1 {
            self.data[self.size] = [r, n.0 as u16, n.1 as u16, t.0 as u16, t.1 as u16];
            self.size += 1;
        }
    }
}

fn digit(c: char) -> bool {
    if c.is_ascii() {
        return c.is_ascii_digit();
    }
    let n = c as u32;
    let k = digits::ZEROS.partition_point(|&a| a <= n);
    n - digits::ZEROS[k - 1] < 10
}

fn number(s: &str) -> usize {
    let mut dot = false;
    let mut end = 0;
    for (i, c) in s.char_indices() {
        if digit(c) {
            end = i + c.len_utf8();
        } else if !dot && c == '.' {
            dot = true;
        } else {
            break;
        }
    }
    end
}

fn space(c: char) -> bool {
    matches!(c, ' ' | '\u{a0}' | '\u{3000}' | '\t')
}

fn field(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 48
        && s.chars().all(|c| {
            if c.is_ascii() {
                c.is_ascii_alphabetic()
            } else {
                !digit(c) && !space(c) && !"。、「」：，！？×".contains(c)
            }
        })
}

fn unit_match(s: &str) -> Option<(u8, usize)> {
    let table = include_bytes!("../dist/index.bin");
    let key = (*s.as_bytes().first()? as usize & 15) * 2;
    let offset = |k: usize| u16::from_le_bytes([table[k], table[k + 1]]) as usize;
    let mut entries = &table[offset(key)..offset(key + 2)];
    while let Some((&len, other)) = entries.split_first() {
        let (item, tail) = other.split_at(len as usize);
        let pattern = &item[1..];
        if s.as_bytes().starts_with(pattern) {
            let rest = &s[pattern.len()..];
            if !rest.starts_with(|c: char| c.is_ascii_alphabetic() || c == '/')
                && (item[0] == b'c' || !rest.starts_with(ideograph))
            {
                return Some((item[0], pattern.len()));
            }
        }
        entries = tail;
    }
    None
}

fn comparison(before: &str, after: &str, pos: usize, n: Span, out: &mut Output<'_>) {
    if before.as_bytes().last().is_none_or(u8::is_ascii_digit)
        && after.as_bytes().first().is_none_or(u8::is_ascii)
    {
        return;
    }
    let table = include_bytes!("../dist/bounds.bin");
    let mut entries = table.as_slice();
    while let Some((&len, other)) = entries.split_first() {
        let (item, tail) = other.split_at(len as usize);
        let pattern = &item[1..];
        let size = pattern.len();
        let marker = item[0];
        let left = marker < 5;
        if left && before.as_bytes().ends_with(pattern) {
            let start = before.len() - size;
            if !before[..start].ends_with(|c: char| c.is_ascii_alphabetic()) {
                out.emit(marker as u16, n, (start, before.len()));
                return;
            }
        } else if !left && after.as_bytes().starts_with(pattern) {
            out.emit(marker as u16 - 2, n, (pos, pos + size));
            return;
        }
        entries = tail;
    }
}

fn ideograph(c: char) -> bool {
    ('一'..='鿿').contains(&c) || ('ァ'..='ヿ').contains(&c)
}

fn anchor(s: &str, n: Span, out: &mut Output<'_>) {
    let (a, b) = n;
    let left = s[..a].trim_end_matches(space);
    let rest = s[b..].trim_start_matches(space);
    let start = s.len() - rest.len();
    let (typ, width) = unit_match(rest).unwrap_or((0, 0));
    let pos = start + width;
    let tail = &s[pos..];
    let opposite = left.chars().next_back();
    if rest.starts_with(',') && rest[1..].starts_with(digit) {
        return;
    }
    if typ == b'c' && !tail.is_empty() {
        let more = tail.trim_start_matches(ideograph);
        if tail.len() - more.len() > 9
            || !more.is_empty() && !more.starts_with(['。', '，', '！', '？', ' '])
        {
            return;
        }
    }
    if opposite.is_some_and(|c| "¥￥€$£₹₩฿₪".contains(c)) {
        out.emit(
            1,
            n,
            (left.len() - opposite.unwrap().len_utf8(), left.len()),
        );
        return;
    }
    if typ != 0 {
        out.emit(if typ == b'x' { 2 } else { 1 }, n, (start, pos));
    }
    let before = out.size;
    comparison(left, tail, pos, n, out);
    if out.size != before && typ == 0 {
        return;
    }
    if let Some(op) = opposite.filter(|&c| matches!(c, '×' | ':' | '：')) {
        let name = left[..left.len() - op.len_utf8()].trim_end_matches(space);
        if field(name) {
            out.emit(2, n, (0, name.len()));
        }
        return;
    }
    if let Some(target) = rest.strip_prefix('〜') {
        let offset = s.len() - target.len();
        if target.starts_with(digit) {
            out.emit(5, n, (offset, offset + number(target)));
        }
        return;
    }
    match typ {
        b'j' if tail.starts_with('の') => {
            let target = &tail[3..];
            let p = s.len() - target.len();
            let mut end = target.len() - target.trim_start_matches(ideograph).len();
            if end == 0 && left.is_empty() {
                let word = target.strip_suffix("がいる").unwrap_or(target);
                if word.chars().all(|c| ('ぁ'..='ゖ').contains(&c)) {
                    end = word.len();
                }
            }
            if target[end..].is_empty()
                || target[end..].starts_with(['を', 'は', 'が', 'に', 'で', 'と', '、', '。', ' '])
            {
                out.emit(2, n, (p, p + end));
            }
        }
        b'c' => out.emit(
            2,
            n,
            (pos, s.len() - tail.trim_start_matches(ideograph).len()),
        ),
        b'j' | b'k' if tail.is_empty() && field(left) && !left.is_ascii() => {
            out.emit(2, n, (0, left.len()))
        }
        b'v' if left.is_empty() => {
            let target = tail.trim_start_matches(space);
            if field(target) {
                out.emit(2, n, (s.len() - target.len(), s.len()));
            }
        }
        0 if start > b && field(rest) && left.is_empty() => out.emit(2, n, (start, s.len())),
        _ => {}
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn analyze(len: usize) -> usize {
    if len > 16384 {
        return 0;
    }
    // JS encodes well-formed strings with TextEncoder. No concurrent calls.
    let io = unsafe { &mut *(&raw mut IO) };
    let Ok(s) = str::from_utf8(&io.input[..len]) else {
        return 0;
    };
    let mut out = Output {
        data: &mut io.edges,
        size: 0,
    };
    let mut i = 0;
    let mut close = '\0';
    let mut last = ' ';
    while i < len {
        let c = s[i..].chars().next().unwrap();
        if close != '\0' {
            if c == close {
                close = '\0';
            }
        } else if digit(c) {
            let b = i + number(&s[i..]);
            if !last.is_ascii_alphanumeric() && !"#-._,/・·".contains(last) {
                anchor(s, (i, b), &mut out);
            }
            i = b;
            last = '0';
            continue;
        } else {
            close = match c {
                '「' => '」',
                '"' => '"',
                '“' => '”',
                '«' => '»',
                _ => '\0',
            };
        }
        last = c;
        i += c.len_utf8();
    }
    out.size
}
