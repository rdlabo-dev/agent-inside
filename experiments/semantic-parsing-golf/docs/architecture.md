# Parser architecture

Semantic Parsing Golf extracts local relations rather than a complete sentence
interpretation. It provides a single source-backed graph without a language
parameter. The default entry point is `parse(source)` (Variant F); alternatives
are exposed by `Variant::parse`.

| Variant | Algorithm and output |
| --- | --- |
| A | Baseline number and symbol scanning. Recognizes decimal digit runs without the structural/Han path; emits nodes, not relations. |
| B | Structural scanning across script changes, including CJK, Latin, Cyrillic, Arabic, Devanagari and Thai, with Unicode decimal and Han numerals. Still extracts nodes without bindings. |
| C | Explicit finite-state cascade. Number, unit, particle, bound and entity states recognize known local orders, including number–classifier–particle–entity and entity–operator–number. Incompatible or incomplete sequences stop without binding. |
| D | Anchor-first local composition with the Tiny profile. Combines number, unit, entity and optional constraint spans, and applies small schema/negation patterns without the full multilingual tables. |
| E | Micro cue tables and ordered slot templates. Packed multilingual strings add units, classifiers, cue patterns and range/scope/condition coverage; the quantity matcher substitutes table templates for local composition. |
| F | Selective Anchor-Island Composition (SAIC). Structural scanning feeds guarded local composition with the Small profile, multilingual tables, and schema rules including the product-length pattern. |

## SAIC: from anchors to islands

The parser streams tokens and considers only recognized numeric anchors for
quantity composition. Adjacent anchors may form a range when the local units
and connector support it. Otherwise, composition checks for local entity and
unit/classifier patterns, including relevant particles and constraint cues.
`5000円以下の赤ワイン` combines the number with `円`, the upper-bound cue
`以下` and the entity `赤ワイン`; the maximum edge runs from entity to
number. A conjunction is not an invitation to bind every number to every
entity: `17匹のカエルと3羽の鳥` produces independent islands. Closed
patterns separately recognize supported negation, schema, scope and condition
phrases that need not have numeric anchors. Small and Maximum also check
unbound numbers for nearby known count nouns and local negation cues for
known predicates in prose. The pass rejects common date, range, identifier,
and auxiliary ambiguities; it is not open-vocabulary attachment.
There is no neural model, complete
grammar, or global disambiguation pass.

Identifier guards reject known contexts such as `Order #17`, `HTTP 404`,
`v2.0`, `Room 302`, `ID: 17`, `No. 17` and `第17`. Boundary and
compatibility checks avoid treating unsupported or incompatible neighbors as an
entity/unit pair. Negation requires a local match with a known action; a
contrastive form like `Cancel the second reservation, not the first.` does
not attach `not` to `Cancel`. These are conservative patterns, not a proof
that all identifiers or ambiguous clauses can be detected. `abstained` means
no relation was emitted, even if nodes were found. A graph containing a
relation can still omit uncertain portions of the input.

## Zero-copy spans

A `Span { start, end }` holds half-open UTF-8 byte offsets, not character
indices. `span.text(result.source)` borrows a slice of the original text;
it returns an empty string for an invalid range. A node stores its ID, kind,
span and an optional normalized numeric value. Directional relations use node
IDs (indices in the vector) as head and dependent. The graph borrows
`source` for its lifetime. The graph vectors allocate; zero-copy refers to
text, not the entire parse. The Wasm ABI serializes offsets into JSON rather
than duplicating source substrings.

## Source budgets

Golf is the sole standalone source file and returns byte-range tuples.
Tiny, Micro, Small and Maximum reuse the graph and scanner/composition
machinery; their gzip budgets count the source files containing those
dependencies and the embedded cue tables. Small also accounts for the prose
module, which does not fit Micro's budget. Maximum supplies extra unit and
connector data, not a different
general-purpose parser. Algorithm variants and source tiers are distinct:
identical behavior on one fixture set does not imply identical build or
source accounting. See the [README](../README.md#final-goal) for measured
sizes and the [optimization log](optimization.md) for tradeoffs.
