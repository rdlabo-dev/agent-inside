use crate::{
    graph::{NodeKind as N, ParseResult, RelationKind as R, Span},
    tiny::{self, Token},
};

const COUNTS: &str = "people|persons|hour|hours|minutes|days|weeks|years|miles|dollars|personnes|heures|jours|ans|mois|habitants|mètres|kilomètres|personas|semanas|meses|años|metros|jugadores|pessoas|horas|dias|minutos|anos|pontos|Menschen|Personen|Tage|Wochen|Stunden|Einwohner|人|年間|秒間|pages|children|students|workers|families|enfants|niños|человек|людей|дней|недель|лет|люди|लोग|लोगों|दिन|साल|คน|người|ngày|năm|명|사람";
const NEGATION: [(&str, &str); 5] = [
    (
        "not",
        "want|know|use|understand|think|recommend|believe|care|work|need|feel|eat|wait|sure",
    ),
    (
        "no",
        "hay|existe|existen|quiere|quieren|quiero|piensa|piensan|creo|cree|quiso|sabía|sabe|hubo|llega|depende|conoce|basta|tienen",
    ),
    (
        "não",
        "há|sei|sabe|quis|conseguia|conseguiu|teve|quer|queria|faz|existe|houve|basta|falta|precisa",
    ),
    (
        "ne",
        "peut|pouvait|doit|sait|veut|peuvent|faut|parvient|semble|pourra|pouvons|permet|possède",
    ),
    (
        "nicht",
        "möglich|bekannt|geklärt|üblich|erwähnt|bestätigen|verhindern",
    ),
];

pub(crate) fn enrich(mut graph: ParseResult<'_>) -> ParseResult<'_> {
    let text = graph.source;
    for token in tiny::scan(text, true) {
        if token.number.is_some() {
            count(&mut graph, token);
        } else if let Some((cue, predicates)) = NEGATION
            .iter()
            .find(|(cue, _)| token.span.text(text).eq_ignore_ascii_case(cue))
            && !text[..token.span.start].ends_with(['-', '\'', '’'])
            && let Some(head) = tiny::at(text, token.span.end, &[*predicates])
            && head.start > token.span.end
            && (*cue != "ne" || tiny::at(text, head.end, &["pas"]).is_some())
            && tiny::at(text, head.end, &["más remedio|sino"]).is_none()
        {
            negate(&mut graph, token.span, head);
        }
    }
    graph
}

fn count(graph: &mut ParseResult<'_>, token: Token) {
    let s = graph.source;
    let raw = token.span.text(s);
    if raw.len() > 3
        || !raw.bytes().all(|c| c.is_ascii_digit())
        || tiny::guarded(s, token.span)
        || !token.number.is_some_and(|n| n > 0.0)
        || graph
            .nodes
            .iter()
            .any(|n| n.span == token.span && n.kind == N::Number)
    {
        return;
    }
    let Some(head) = tiny::at(s, token.span.end, &[COUNTS]) else {
        return;
    };
    let compact = matches!(head.text(s), "人" | "年間" | "秒間");
    let left = &s[..token.span.start];
    if (head.start == token.span.end && !compact)
        || s[head.end..].starts_with(['-', '/', '’', '\''])
        || compact
            && (left.ends_with(char::is_alphanumeric)
                || !s[head.end..].starts_with(char::is_whitespace) && !tiny::boundary(s, head.end))
        || ambiguous(s, token.span.start, head.end)
    {
        return;
    }
    let dep = graph.node(N::Number, token.span, token.number);
    let head = graph.node(N::Entity, head, None);
    graph.bind(head, dep, R::Quantity);
}

fn ambiguous(s: &str, start: usize, end: usize) -> bool {
    const JOIN: &str = "and|or|to|y|o|ó|e|em|ou|et|à|a|bis|und|oder|até|hasta|至|到|〜|～|–|—";
    const QUALIFIER: &str = "less than|more than|fewer than|at least|at most|over|under|menos de|más de|mais de|moins de|plus de|entre|between|ca.|casi|chapter|section|january|february|march|april|may|june|july|august|september|october|november|december|tháng|тысяч|миллионов";
    const NUMERAL: &str = "one|two|three|four|five|six|seven|eight|nine|ten|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|um|dois|três|quatro|cinq|deux|trois";
    let left = s[..start].trim_end();
    let number = |word: &str| {
        word.chars().any(char::is_numeric)
            || NUMERAL.split('|').any(|n| word.eq_ignore_ascii_case(n))
    };
    if left.split_whitespace().next_back().is_some_and(number)
        || tiny::before(s, start, &[JOIN]).is_some_and(|join| {
            let before = &s[..join.start];
            before.split_whitespace().rev().take(2).any(number)
        })
        || tiny::before(s, start, &[QUALIFIER]).is_some()
    {
        return true;
    }
    let tail = &s[end..];
    tiny::at(tail, 0, &[JOIN]).is_some_and(|join| {
        tail[join.end..]
            .split_whitespace()
            .next()
            .is_some_and(number)
    }) || tail.split_whitespace().next().is_some_and(number)
        || tiny::at(
            tail,
            0,
            &["cuadrados|cuadradas|cúbicos|quadrados|carrés|carrées"],
        )
        .is_some()
}

fn negate(graph: &mut ParseResult<'_>, cue: Span, head: Span) {
    if graph
        .relations
        .iter()
        .any(|r| r.kind == R::Negation && graph.nodes[r.head].span == head)
    {
        return;
    }
    let kind = match head.text(graph.source) {
        "sure" | "möglich" | "bekannt" | "üblich" => N::Modifier,
        _ => N::Action,
    };
    let h = graph.node(kind, head, None);
    let d = graph.node(N::Modifier, cue, None);
    graph.bind(h, d, R::Negation);
}
