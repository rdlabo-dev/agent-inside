# Semantic Parsing Golf • pilot protocol

The two different tasks are evaluated independently. The text track returns
relations with exact UTF-8 positions. The tool track binds a description to
its disclosed field. Only the latter rewrites the input of a final answer.
Neither product candidate contains a model, a test-specific solution, a
language selector, a tokenizer library, a benchmark harness or network code.

## Text track

Count raw bytes at 1,000, 5,000, 10,000, 50,000 and 100,000. Count gzip
separately. Keep complete UTF-8 ECMAScript modules (including rules, using
native Unicode regex and TextEncoder) separate from wasm32 binaries with
zero imports. Include all in-module data and all parsing and binding code.
Wasm may return compact tuples stored in memory. List any loader and decoder
bytes separately. Report measured artifacts, including ones missing a goal.
A smaller implementation is eligible at larger limits. Never pad an entry.

Every candidate takes the raw string without language tags, token boundaries,
answers or hints. Demand exact ordered tuples of relation, decimal span,
target span. Each span is a half-open byte interval in the original UTF-8.
Use the five relations defined in ../PLAN.md. An adjectival head does not
replace a noun. Count a calendar unit explicitly written as a suffix (年, 月,
etc.) as a unit, a clock or standalone year has no edge. For a scaled amount
the number includes the multiplier. Preserve signs and numeric separators.
Use the source-language spelling, including inflection. Do not infer omitted
units across coordinated values. For inequalities only label an explicit
lower or upper bound. A table key or item label explicitly related by a
colon or multiplication sign counts as a quantity target, if unambiguous.
Under uncertainty abstain. Every excess edge is a false positive even if
another edge is correct. Count misses, duplicate edges and unsupported
languages. Empty results have undefined precision. Report exact counts
and recall at 99% precision per dataset. A tiny sample does not establish
an underlying 99% guarantee.

Development may use the 250 original constructed cases and the earlier
150 UD annotations (previously scored in a different study). Freeze a
hand-designed cascade separately from data-selected variants. For data
selection try removing whole rules, grouping declarations with shared
context and selecting under the byte budget. Use these development cases
only, with a fully reproducible objective. Never inspect final predictions
to select rules. Count table data and rule syntax with the rules for the JS
engine. Retain every fixed candidate, including negative results.

Use FLORES-200 devtest as a different, untouched domain. Process all 1,012
sentences in each of the 15 languages. For manual semantic gold, sort rows
whose English text contains a decimal digit by the SHA-256 of
`msp-golf-v1|devtest|<1-based-line-number>`. Take the first 30 and all 15
translations, including translations spelling numbers out. This is 450
sentences from **30** parallel groups. Freeze all candidates before reading
this sample and label before evaluating. Store spans and row IDs only. Use a
single annotation pass plus consistency checks. Report all emitted edges
on the other sentences separately, without assigning them semantic scores.
The sample is too small for strong cross-language generalization. The frozen
FLORES-200 source and digest are in flores.py.

Latency target is 100 microseconds at the 95th percentile of warm calls.
Use 256 Unicode scalar inputs, multiple workloads, 300 warmups and 2,000
measurements each. Include any input encoding and materialization of
returned intervals. Separate size, throughput and application efficacy.

## Tool track

56 synthetic questions. Freeze the wire bodies before running any new
responses (trial SHA-256
`3aa0a6c96d7513535b93370ce5141fa6adbc9c3b40504e49dd86912de42539d1`).
Same model and reasoning, fixed read order, no new reply constraints,
original output bytes. Reverse each question's presentation order in the
second repetition. Share identical bodies only within a question and
repetition. Use the existing session as the subject of observation only,
with explicit opt-in. Keep all outcomes. No API key fallback.

Compare field text, full schema, automatically extracted roles and the
compact form from the same parser. On the original 44 questions include
a separately marked feasibility control with explicitly authored roles
where the parser abstains. Never use that control in the parser. On
12 fresh questions add the unannotated input. A further 56 earlier
contrast items are for offline checks only. No resumption of that study.

Measure actual input and output, sum, latency, changes in both directions,
false assertions and unnecessary abstentions. Closed tasks use case-folded,
NFKC, whitespace-insensitive exact ordered answers. Price replies are free
prose. Separate mechanical co-occurrence of facts from actual correctness.
Inspect ambiguous prose with method identities hidden. The meter has no model judge.
Previous end-to-end and final-answer-only results are separate series.
Failure to obtain a paired response is missing evidence. Do not count
offline token estimates as measured savings or fill in unobserved output.


## Candidate lock

Keep the complete ECMAScript phrase and rule modules, the development-only
selector and a second selector that must also preserve the ten motivating
phrases. Compare four Rust compact builds and the general MSP prototype.
All sizes include all tables in the submitted module. The wasm32 builds use
a lossless Binaryen pass except for MSP, which uses the original raw budget.
Count the actual raw module read by the host and show the linker output too.
Hash candidate bytes before reading the FLORES sample. Attribute gzip to
each file alone. If the target machine, compiler or minifier changes, record
the new hashes separately.

## Annotation details before running candidates

The file gold.tsv stores only line numbers, languages, text digests and
byte positions, in the same order as the sample. This is a provisional
annotation by one reviewer. No independent adjudication. Named month and
clock expressions are not counted. Count an explicitly written year, month
or day suffix, including a spaced suffix, and number-classifier pairs.
Ordinal century labels have no independent count edge. An explicit range
of two century numbers may have a range edge. A score in a game is not a
range. Count only a locally expressed unit or counted noun head, excluding
ellipses or distant references. For an interval with a unit after its
second endpoint, count that endpoint's unit and a range edge. For two
alternative units written together preserve the complete paired spelling.
A measured race duration followed by its unit includes the whole timecode.
For East Asian duration components, count each explicitly suffixed component.
Include an adjacent written scale or fraction in a number when contiguous.
For a currency with a scale, match the actual currency phrase, not the
first nearby symbol in isolation. Some choices are debatable, especially
token boundaries in non-segmented languages. An ordinal, reference and
decimal number are distinguished by use, not glyphs. The dataset contains
460 labeled relationships and no example of an explicit upper bound.

## New experiment after seeing the first sample

Complete-expression Golf entries emitted no edges on the first sample.
Try two independent 1,000-byte sentence scanners (window and inline).
The first sample informed this change, so do not use it to estimate these
two entries. Keep all nine prior candidates for context. Freeze both new
ones before reading the corresponding FLORES-200 **dev** split. Use the
same unmodified sampler, now with split string dev, taking all translations
of 30 other English digit-bearing lines. Keep the same label definitions.
Keep precision undefined for zero emitted edges. Never pool the samples
for choosing a winner.

## Source formatting after measurement

[The original follow-up manifest](original-extra.sha256) records the measured
955-byte `window` module. Using a function declaration and removing redundant
regular expression escapes for the repository style produced a 956-byte
build. Both emitted identical ordered relations on all 14,955 dev sentences.
[The rebuild manifest](extra.sha256) pins that formatted module. The reported
size and latency refer to the original. No rule was selected on these results.
