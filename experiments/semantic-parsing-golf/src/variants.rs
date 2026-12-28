use crate::{
    graph::{ParseResult, RelationKind, Span},
    small, tiny,
};

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub enum Variant {
    A,
    B,
    C,
    D,
    E,
    #[default]
    F,
}

impl Variant {
    pub fn parse(self, source: &str) -> ParseResult<'_> {
        match self {
            Self::A => variant_a(source),
            Self::B => variant_b(source),
            Self::C => variant_c(source),
            Self::D => variant_d(source),
            Self::E => variant_e(source),
            Self::F => variant_f(source),
        }
    }
}

/// Number and symbol extraction baseline.
pub fn variant_a(source: &str) -> ParseResult<'_> {
    tiny::numbers(source, false)
}

/// Structural scanner with Unicode script transitions and Han numeral recognition.
pub fn variant_b(source: &str) -> ParseResult<'_> {
    tiny::numbers(source, true)
}

enum State {
    Number,
    Unit(Span),
    Particle(Span, Span),
    Bound(Span, Span, RelationKind),
    Entity(Option<Span>, Span),
    Stop,
}

/// Finite-state cascade over the local quantity and classifier patterns.
pub fn variant_c(source: &str) -> ParseResult<'_> {
    let mut result = ParseResult::new(source);
    let matchers = [&[tiny::UNITS], &[tiny::PARTICLES], &[tiny::ENTITIES]];
    for token in tiny::scan(source, true) {
        if token.number.is_none() || tiny::guarded(source, token.span) {
            continue;
        }
        let mut state = State::Number;
        let mut limit = small::limit_before(source, token.span.start, small::Profile::Tiny);
        loop {
            state = match state {
                State::Number => {
                    if let Some(unit) = tiny::at(source, token.span.end, matchers[0]) {
                        State::Unit(unit)
                    } else if let Some(entity) =
                        tiny::entity_at(source, token.span.end, matchers[2])
                            .filter(|e| e.start > token.span.end)
                    {
                        State::Entity(None, entity)
                    } else if let Some(entity) = tiny::before(source, token.span.start, &["×|x|*"])
                        .and_then(|operator| tiny::before(source, operator.start, matchers[2]))
                    {
                        State::Entity(None, entity)
                    } else {
                        State::Stop
                    }
                }
                State::Unit(unit) => {
                    if let Some((cue, kind)) =
                        small::limit_after(source, unit.end, small::Profile::Tiny)
                    {
                        State::Bound(unit, cue, kind)
                    } else if let Some(particle) = tiny::at(source, unit.end, matchers[1]) {
                        State::Particle(unit, particle)
                    } else if let Some(entity) = tiny::entity_at(source, unit.end, matchers[2])
                        .or_else(|| tiny::before(source, token.span.start, matchers[2]))
                    {
                        State::Entity(Some(unit), entity)
                    } else {
                        State::Stop
                    }
                }
                State::Bound(unit, cue, kind) => {
                    if limit.is_some() {
                        State::Stop
                    } else {
                        limit = Some((cue, kind));
                        if let Some(particle) = tiny::at(source, cue.end, matchers[1]) {
                            State::Particle(unit, particle)
                        } else if let Some(entity) = tiny::entity_at(source, cue.end, matchers[2]) {
                            State::Entity(Some(unit), entity)
                        } else {
                            if tiny::boundary(source, cue.end)
                                && tiny::compatible(Some(unit), None, source)
                            {
                                tiny::bind_quantity(&mut result, token, None, Some(unit), limit);
                            }
                            State::Stop
                        }
                    }
                }
                State::Particle(unit, particle) => {
                    tiny::entity_at(source, particle.end, matchers[2])
                        .map_or(State::Stop, |e| State::Entity(Some(unit), e))
                }
                State::Entity(unit, entity) => {
                    if tiny::compatible(unit, Some(entity), source) {
                        tiny::bind_quantity(&mut result, token, Some(entity), unit, limit);
                    }
                    State::Stop
                }
                State::Stop => break,
            };
        }
    }
    tiny::negation(&mut result, tiny::NEGATION);
    result
}

/// Local composition without the multilingual rule tables.
pub fn variant_d(source: &str) -> ParseResult<'_> {
    small::parse_with(source, small::Profile::Tiny)
}

/// Packed multilingual cue tables and ordered slot patterns.
pub fn variant_e(source: &str) -> ParseResult<'_> {
    small::parse_table(source)
}

/// Selective Anchor-Island Composition, the default.
pub fn variant_f(source: &str) -> ParseResult<'_> {
    small::parse(source)
}
