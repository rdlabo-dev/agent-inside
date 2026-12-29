use crate::types::{Graph, Label, Span, Term};
use crate::words::{finder, first, han, western};

// Only predicates have a small cross-language normalization. Objects always come from the caller.
#[rustfmt::skip]
const VERBS:&[(Label,&[Label])]=&[
 ("search",&["find","finds","search","searches","look up","lookup","buscar","busca","busque","encontrar","encuentra","探し","探す","検索","查找","搜索","寻找"]),
 ("read",&["read","reads","get","gets","show","shows","check","checks","list","lists","fetch","fetches","retrieve","retrieves","mostrar","muestra","obtener","obtiene","consulta","consultar","revisa","lee","表示","確認","取得","見せ","教え","調べ","显示","获取","查看","列出","读取"]),
 ("create",&["create","creates","add","adds","crea","crear","作成","作って","追加","创建","新增"]),
 ("update",&["update","updates","change","changes","modify","modifies","actualizar","actualiza","actualices","cambia","cambiar","変更","変えて","更新","修改","更改","编辑"]),
 ("delete",&["delete","deletes","remove","removes","borra","borres","borrar","elimina","eliminar","elimines","削除","消して","删除","移除"]),
 ("send",&["send","sends","enviar","envía","envíes","送信","送っ","送ら","发送"]),
 ("cancel",&["cancel","cancels","cancelar","cancela","canceles","取消","キャンセル","取り消"]),
 ("reserve",&["book","books","reserve","reserves","reservar","reserva","予約","预订","预约","预定"]),
 ("draft",&["draft","drafts","redacta","下書き","起草"]),
 ("preview",&["preview","previews","previsualizar","プレビュー","预览"]),
];

#[rustfmt::skip]
const MODS:&[Term]=&[
 ("禁煙","nonsmoking"),("无烟","nonsmoking"),("non-smoking","nonsmoking"),("nonsmoking","nonsmoking"),("sin humo","nonsmoking"),
 ("available","available"),("disponibles","available"),("disponible","available"),("空き","available"),("可用","available"),
 ("quiet","quiet"),("静かな","quiet"),("安静","quiet"),("静音","quiet"),
 ("total","total"),("合計","total"),("总计","total")
];

pub fn action(s: &str) -> Option<(Span, Label)> {
    let mut best = None;
    let find = finder(s);
    for &(key, forms) in VERBS {
        for word in forms {
            if let Some(at) = find(word) {
                if s[at.end..].starts_with(['の', 'を', 'が', '的'])
                    && !s[at.end..].starts_with("が確定")
                    && !s[at.end..].starts_with("を実行")
                {
                    continue;
                }
                if best
                    .as_ref()
                    .is_none_or(|(p, _): &(Span, Label)| p.start > at.start)
                {
                    best = Some((at, key));
                }
            }
        }
    }
    best
}
// An open-ended sequence after a verb need not be its object.
// Keep only a delimited phrase and never take a prefix of a compound.
fn east(s: &str, v: &Span) -> Option<Span> {
    let left = s[..v.start].trim_end().strip_suffix('を')?;
    let prefix = left.trim_end_matches(han);
    let name = &left[prefix.len()..];
    if name.is_empty()
        || !(prefix.is_empty()
            || prefix.ends_with(['の', 'は', 'も', 'に', 'で', '、', ' ', ','])
            || first(name, MODS).is_some())
    {
        return None;
    }
    Some(prefix.len()..left.len())
}

fn latin(s: &str, v: &Span) -> Option<Span> {
    let mut rest = s[v.end..].trim_start();
    while let Some((article, tail)) = rest.split_once(' ') {
        if !matches!(
            article,
            "for"
                | "the"
                | "a"
                | "an"
                | "my"
                | "la"
                | "los"
                | "las"
                | "el"
                | "un"
                | "una"
                | "mis"
                | "me"
                | "all"
        ) {
            break;
        }
        rest = tail.trim_start();
    }
    let tail = rest.trim_start_matches(|c: char| western(c) || c == '-');
    let name = &rest[..rest.len() - tail.len()];
    if !name.starts_with(|c: char| c.is_ascii_alphabetic())
        || matches!(
            name,
            "it" | "them"
                | "this"
                | "that"
                | "these"
                | "those"
                | "one"
                | "eso"
                | "lo"
                | "of"
                | "in"
                | "to"
                | "at"
                | "for"
                | "on"
                | "de"
                | "si"
                | "que"
                | "if"
                | "only"
                | "as"
                | "with"
                | "para"
                | "tomorrow"
                | "today"
                | "yesterday"
        )
    {
        return None;
    }
    let next = tail.split_whitespace().next();
    if !matches!(
        next,
        None | Some(
            "for" | "with" | "in" | "at" | "to" | "from" | "by" | "de" | "en" | "para" | "con"
        )
    ) && !first(name, MODS).is_some_and(|(r, _)| r.start == 0)
    {
        return None;
    }
    let start = s.len() - rest.len();
    Some(start..start + name.len())
}

pub fn extract(s: &str, g: &mut Graph, pronoun: bool) -> Option<usize> {
    let (v, op) = action(s)?;
    let id = g.node("action", v.clone(), op, "lexical");
    if pronoun {
        return Some(id);
    }
    let is_latin = s[v.clone()].starts_with(western);
    let target = if is_latin { latin(s, &v) } else { east(s, &v) };
    if let Some(mut span) = target {
        let mut modifier = None;
        if let Some((m, k)) = first(&s[span.clone()], MODS)
            && m.start == 0
        {
            let start = span.start;
            span.start += m.end;
            modifier = Some((start..span.start, k));
            if is_latin
                && span.is_empty()
                && let Some(next) = latin(s, &(start..span.start))
            {
                span = next
            }
        }
        if !span.is_empty() {
            let target = g.node("entity", span.clone(), &s[span], "lexical");
            g.link(id, "target", target, "lexical");
            if let Some((r, k)) = modifier {
                let m = g.node("property", r, k, "lexical");
                g.link(target, "modifier", m, "lexical");
            }
        }
    }
    Some(id)
}
