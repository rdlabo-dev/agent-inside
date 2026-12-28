use crate::{
    graph::{NodeKind as N, ParseResult, RelationKind as R, Span},
    micro,
    tiny::{self, Token, at, before, boundary, compatible, sentence_end},
};

#[derive(Clone, Copy, PartialEq, PartialOrd)]
pub(crate) enum Profile {
    Tiny,
    Micro,
    Small,
    Extended {
        units: &'static str,
        particles: &'static str,
    },
}

#[derive(Clone, Copy, Default)]
struct Island {
    unit: Option<Span>,
    limit: Option<(Span, R)>,
    entity: Option<Span>,
}

fn trim_start(s: &str, start: usize) -> usize {
    s.len() - s[start..].trim_start().len()
}

fn literal(text: &str, cue: &str) -> bool {
    text.eq_ignore_ascii_case(cue)
}

fn sets(base: &'static str, extra: &'static str, p: Profile) -> [&'static str; 2] {
    [base, if p >= Profile::Micro { extra } else { "" }]
}

fn units(p: Profile) -> [&'static str; 3] {
    let [base, more] = sets(tiny::UNITS, micro::UNITS, p);
    let extra = match p {
        Profile::Extended { units, .. } => units,
        _ => "",
    };
    [base, more, extra]
}

fn particles(p: Profile) -> [&'static str; 3] {
    let extra = match p {
        Profile::Extended { particles, .. } => particles,
        _ => "",
    };
    let [base, more] = sets(tiny::PARTICLES, micro::PARTICLES, p);
    [base, more, extra]
}

fn entities(p: Profile) -> [&'static str; 2] {
    sets(tiny::ENTITIES, micro::ENTITIES, p)
}

pub(crate) fn limit_after(s: &str, end: usize, p: Profile) -> Option<(Span, R)> {
    [
        (sets("以下|≤|<=", "以下|이하", p), R::Maximum),
        (sets("以上|≥|>=", "以上|이상", p), R::Minimum),
        (sets("", "ちょうど|恰好", p), R::Exact),
    ]
    .into_iter()
    .filter_map(|(cues, k)| at(s, end, &cues).map(|cue| (cue, k)))
    .max_by_key(|(cue, _)| cue.end)
}

pub(crate) fn limit_before(s: &str, start: usize, p: Profile) -> Option<(Span, R)> {
    [
        (sets(tiny::MAX, micro::MAX, p), R::Maximum),
        (sets(tiny::MIN, micro::MIN, p), R::Minimum),
        (sets("", micro::EXACT, p), R::Exact),
        (sets("", micro::COMPARISON, p), R::Comparison),
    ]
    .into_iter()
    .filter_map(|(cues, k)| before(s, start, &cues).map(|cue| (cue, k)))
    .min_by_key(|(cue, _)| cue.start)
}

fn parse_right(
    s: &str,
    token: Token,
    p: Profile,
    unit: Option<Span>,
    suffix: Option<(Span, R)>,
) -> Island {
    let end = suffix
        .map(|(span, _)| span)
        .or(unit)
        .map_or(token.span.end, |span| span.end);
    let particle = at(s, end, &particles(p));
    let entity =
        tiny::entity_at(s, particle.map_or(end, |span| span.end), &entities(p)).filter(|e| {
            (unit.is_some() || suffix.is_some() || e.start > token.span.end)
                && (particle.is_none() || unit.is_some() || suffix.is_some())
        });
    Island {
        unit,
        limit: suffix,
        entity,
    }
}

fn compose(s: &str, token: Token, p: Profile) -> Island {
    let end = token.span.end;
    if let Some(entity) = tiny::entity_at(s, end, &entities(p)).filter(|e| e.start > end) {
        return Island {
            entity: Some(entity),
            limit: limit_before(s, token.span.start, p),
            unit: None,
        };
    }
    let mut island = Island::default();
    let mut end = token.span.end;
    if let Some(unit) = at(s, end, &units(p)) {
        island.unit = Some(unit);
        end = unit.end;
    }
    if let Some((span, kind)) = limit_after(s, end, p) {
        island.limit = Some((span, kind));
    }
    island = parse_right(s, token, p, island.unit, island.limit);
    if island.entity.is_none() {
        let operator = before(s, token.span.start, &["×|x|*"]);
        island.entity = operator
            .and_then(|op| before(s, op.start, &entities(p)))
            .or_else(|| {
                island
                    .unit
                    .and_then(|_| before(s, token.span.start, &entities(p)))
            });
    }
    if island.limit.is_none() && (island.entity.is_some() || island.unit.is_some()) {
        island.limit = limit_before(s, token.span.start, p);
    }
    island
}

#[derive(Clone, Copy)]
enum Slot {
    Unit,
    Limit,
    Particle,
    Entity,
    Operator,
}

fn table_match(s: &str, token: Token, p: Profile) -> Island {
    use Slot::{Entity, Limit, Operator, Particle, Unit};
    let right: &[&[Slot]] = &[
        &[Unit, Limit, Particle, Entity],
        &[Unit, Limit, Entity],
        &[Unit, Particle, Entity],
        &[Limit, Particle, Entity],
        &[Limit, Entity],
        &[Unit, Entity],
        &[Entity],
        &[Unit, Limit],
        &[Unit],
    ];
    let left: &[&[Slot]] = &[&[Operator, Entity], &[Entity]];
    for pattern in right {
        let mut end = token.span.end;
        let mut island = Island::default();
        let mut matched = true;
        for slot in *pattern {
            let span = match slot {
                Unit => {
                    island.unit = at(s, end, &units(p));
                    island.unit
                }
                Limit => {
                    island.limit = limit_after(s, end, p);
                    island.limit.map(|(span, _)| span)
                }
                Particle => at(s, end, &particles(p)),
                Entity => {
                    island.entity = tiny::entity_at(s, end, &entities(p))
                        .filter(|e| end != token.span.end || e.start > end);
                    island.entity
                }
                Operator => None,
            };
            let Some(span) = span else {
                matched = false;
                break;
            };
            end = span.end;
        }
        if !matched {
            continue;
        }
        if island.entity.is_none() {
            for pattern in left {
                let mut start = token.span.start;
                if matches!(pattern.first(), Some(Operator)) {
                    let Some(op) = before(s, start, &["×|x|*"]) else {
                        continue;
                    };
                    start = op.start;
                } else if island.unit.is_none() {
                    continue;
                }
                island.entity = before(s, start, &entities(p));
                if island.entity.is_some() {
                    break;
                }
            }
        }
        island.limit = island
            .limit
            .or_else(|| limit_before(s, token.span.start, p));
        return island;
    }
    let entity =
        before(s, token.span.start, &["×|x|*"]).and_then(|op| before(s, op.start, &entities(p)));
    Island {
        entity,
        ..Island::default()
    }
}

fn emit(s: &str, result: &mut ParseResult<'_>, token: Token, island: Island) {
    if !compatible(island.unit, island.entity, s)
        || island.entity.is_some_and(|e| e.start >= token.span.end)
            && before(s, token.span.start, &["×|x|*"]).is_some()
    {
        return;
    }
    if island.entity.is_none()
        && !island.unit.is_some_and(|unit| {
            boundary(
                s,
                island
                    .limit
                    .filter(|(span, _)| span.start >= unit.end)
                    .map_or(unit.end, |(span, _)| span.end),
            )
        })
    {
        return;
    }
    tiny::bind_quantity(result, token, island.entity, island.unit, island.limit);
}

fn joins_range(s: &str) -> bool {
    s.len() <= 8 && (matches!(s, "-" | "−") || micro::RANGE.split('|').any(|cue| literal(s, cue)))
}

fn range(result: &mut ParseResult<'_>, t: Token, next: Token, p: Profile) -> bool {
    let s = result.source;
    let join = s[t.span.end..next.span.start].trim();
    if !joins_range(join) {
        return false;
    }
    if t.number
        .zip(next.number)
        .is_none_or(|(lower, upper)| lower > upper)
        || ["#", "＃", "第"]
            .iter()
            .any(|prefix| s[..next.span.start].trim_end().ends_with(prefix))
    {
        return true;
    }
    let island = parse_right(s, next, p, at(s, next.span.end, &units(p)), None);
    if !compatible(island.unit, island.entity, s)
        || island.entity.is_none() && !island.unit.is_some_and(|u| boundary(s, u.end))
    {
        return true;
    }
    let target = island.entity.or(island.unit).unwrap();
    let head = result.node(
        N::Range,
        Span {
            start: t.span.start,
            end: next.span.end,
        },
        None,
    );
    let low = result.node(N::Number, t.span, t.number);
    let high = result.node(N::Number, next.span, next.number);
    let e = result.node(
        if island.entity.is_some() {
            N::Entity
        } else {
            N::Unit
        },
        target,
        None,
    );
    result.bind(head, low, R::RangeMin);
    result.bind(head, high, R::RangeMax);
    result.bind(e, head, R::Quantity);
    if let Some(u) = island.unit.filter(|_| island.entity.is_some()) {
        let unit = result.node(N::Unit, u, None);
        result.bind(head, unit, R::Unit);
    }
    true
}

fn length_schema(result: &mut ParseResult<'_>) {
    let s = result.source;
    let Some(field) = at(s, 0, &["The total length|Total length"]) else {
        return;
    };
    let Some(of) = at(s, field.end, &["of the"]) else {
        return;
    };
    let Some(product) = at(s, of.end, &["product"]) else {
        return;
    };
    let unit =
        at(s, product.end, &["in"]).and_then(|cue| at(s, cue.end, &["centimeters|centimetres|cm"]));
    if !sentence_end(s, unit.map_or(product.end, |u| u.end)) {
        return;
    }
    let head = result.node(N::Entity, field, None);
    let dep = result.node(N::Entity, product, None);
    result.bind(head, dep, R::Entity);
    if let Some(unit) = unit {
        let dep = result.node(N::Unit, unit, None);
        result.bind(head, dep, R::Unit);
    }
}

fn condition(result: &mut ParseResult<'_>) {
    let s = result.source;
    let Some(action) = at(s, 0, &["notify"]) else {
        return;
    };
    let Some(target) = at(s, action.end, &["me"]) else {
        return;
    };
    let Some(cue) = at(s, target.end, &[micro::CONDITION]) else {
        return;
    };
    let start = trim_start(s, cue.end);
    let Some(predicate) = at(
        s,
        start,
        &["the price changes|the reservation is confirmed"],
    )
    .filter(|span| sentence_end(s, span.end)) else {
        return;
    };
    let head = result.node(N::Action, action, None);
    let target = result.node(N::Entity, target, None);
    let condition = result.node(N::Condition, predicate, None);
    result.bind(head, target, R::Target);
    result.bind(head, condition, R::Condition);
}

fn scope(result: &mut ParseResult<'_>) {
    let s = result.source;
    for (field, phrase) in micro::SCOPE
        .split(';')
        .filter_map(|row| row.split_once('/'))
    {
        if let Some(field) = at(s, 0, &[field])
            && let Some(scope) = at(s, field.end, &[phrase]).filter(|m| sentence_end(s, m.end))
        {
            let head = result.node(N::Entity, field, None);
            let dep = result.node(N::Scope, scope, None);
            result.bind(head, dep, R::Scope);
            return;
        }
    }
}

pub(crate) fn parse_with(s: &str, p: Profile) -> ParseResult<'_> {
    parse_config::<true, true>(s, p, false)
}

pub(crate) fn parse_table(s: &str) -> ParseResult<'_> {
    parse_config::<true, true>(s, Profile::Micro, true)
}

pub(crate) fn parse_mode<const GUARD: bool, const STRUCTURAL: bool>(s: &str) -> ParseResult<'_> {
    parse_config::<GUARD, STRUCTURAL>(s, Profile::Small, false)
}

fn parse_config<const GUARD: bool, const STRUCTURAL: bool>(
    s: &str,
    p: Profile,
    table: bool,
) -> ParseResult<'_> {
    let mut result = ParseResult::new(s);
    let mut tokens = tiny::scan(s, STRUCTURAL)
        .filter(|t| t.number.is_some())
        .peekable();
    while let Some(token) = tokens.next() {
        let guarded = GUARD && tiny::guarded(s, token.span);
        if p >= Profile::Micro
            && tokens.peek().is_some_and(|&next| {
                if guarded {
                    let join = s[token.span.end..next.span.start].trim();
                    joins_range(join)
                } else {
                    range(&mut result, token, next, p)
                }
            })
        {
            tokens.next();
        } else if !guarded {
            let island = if table {
                table_match(s, token, p)
            } else {
                compose(s, token, p)
            };
            emit(s, &mut result, token, island);
        }
    }
    tiny::negation(
        &mut result,
        if p >= Profile::Micro {
            micro::NEGATION
        } else {
            tiny::NEGATION
        },
    );
    let [includes, excludes] = if p >= Profile::Micro {
        [micro::INCLUDES, micro::EXCLUDES]
    } else {
        ["including", ""]
    };
    tiny::price_schema(&mut result, includes, excludes);
    if p >= Profile::Small {
        length_schema(&mut result);
    }
    if p >= Profile::Micro {
        condition(&mut result);
        scope(&mut result);
    }
    result
}

pub fn parse(source: &str) -> ParseResult<'_> {
    crate::prose::enrich(parse_with(source, Profile::Small))
}
