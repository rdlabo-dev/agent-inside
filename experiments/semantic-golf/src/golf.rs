// Emit directed UTF-8 byte spans: relation, dependent start/end, head start/end.
pub fn scan(s: &str, emit: &mut dyn FnMut(&str, usize, usize, usize, usize)) {
    let mut start = None;
    for (i, c) in s.char_indices().chain([(s.len(), ' ')]) {
        if c.is_ascii_digit() {
            start.get_or_insert(i);
        } else if let Some(a) = start.take() {
            if s[..a].ends_with('#') {
                continue;
            }
            emit("number", a, i, a, i);
            let r = s[i..].trim_start();
            let b = s.len() - r.len();
            let word = r
                .split(|x: char| !x.is_ascii_alphabetic())
                .next()
                .unwrap_or("");
            let end = b + word.len();
            if matches!(
                word,
                "kg" | "cm" | "mm" | "km" | "ml" | "GB" | "MB" | "Hz" | "mg"
            ) {
                emit("unit", b, end, a, i);
            } else if b > i && word.len() >= 4 && word.ends_with('s') {
                emit("quantity", a, i, b, end);
            } else if let Some(u) = r.chars().next().filter(|x| "匹羽頭枚冊只件".contains(*x))
            {
                let j = b + u.len_utf8();
                emit("unit", b, j, a, i);
                let k = j + if s[j..].starts_with('の') { 3 } else { 0 };
                let tail = s[k..]
                    .split(['、', '。', '，', ' ', 'と', 'を', 'が', 'に', 'の'])
                    .next()
                    .unwrap_or("");
                if !tail.is_empty() && !tail.chars().any(|x| x.is_ascii_digit()) {
                    emit("quantity", a, i, k, k + tail.len());
                }
            }
        }
    }
}
