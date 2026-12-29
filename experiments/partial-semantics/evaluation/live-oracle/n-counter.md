# N counterexamples

Run `node n-counter.mjs` for counts, `node --test n-counter.test.mjs` for the
controls and `node n-counter.mjs audit` for all 1,120 paired renderings and
10,000 mass conversions. These are offline falsification probes of the
[frozen N implementations](n-cases.mjs), separate from live SDK trials.

A collision means the **same question and annotation** receive identical
model-facing text from two stores requiring different answers. No reader
given only this input can be correct on both. Distinct text alone gives no
accuracy guarantee. An unresolved graph falls back to raw JSON as in the
adapter. The answer key never enters the renderer.

## Original controls

From each split take every same-question contrast pair. This gives 11
structures in four languages, including duplicate versus conflicting counts.
The payment pair changes the question and the ambiguous case lacks a matched
partner. All eight renderers distinguish all 44 pairs per split. Ncalc emits
72 correct values and withholds 16 unsupported values on each split.

## Beyond the original contract

The following diagnostic pairs extend the fixture grammar or remove an
annotation. The same probes exercise four localized templates. English
questions specify the test criterion for all templates. Count each row
separately. The tests reuse structures and do not estimate traffic frequencies.

| Probe | Pairs | N0 | N2 | N4 | N5 | N6 | N7 | N8 | Ncalc |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Free text containing line or field separators | 20 | 0 | 0 | 8 | 8 | 8 | 4 | 4 | 0 |
| Duplicate or NFKC-equivalent names | 8 | 0 | 0 | 0 | 0 | 0 | 4 | 0 | 0 |
| Date, currency or certainty field retained | 12 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Same stores, qualifier omitted from annotation | 12 | 0 | 0 | 0 | 0 | 0 | 12 | 0 | 0 |

- **Reject unescaped prose as a lossless format for open strings.** N7 emits
  the same two lines below for a single literal tag containing a newline
  and for contradictory tags `red` and `blue`. N8 separates sentence lines
  but a delimiter within a field can still move the property/value boundary.
  The JSON and keyed tuple controls round-trip all 280 stores.
- **Match the app's notion of identity.** Exact duplicate names trigger raw
  fallback. Under a host rule treating `Ａster` and `Aster` as identical,
  N7 removes the competing record and Ncalc makes four unsupported claims.
  This finding depends on the added identity rule.
- **Reject projection on an incomplete predicate.** Changing only the linked
  date, currency or source status reverses whether a value can be asserted.
  With both predicates retained N7 distinguishes all pairs. When one is
  missing N7 loses all 12 distinctions and Ncalc asserts 12 unsupported
  values. Ncalc still preserves separate source sentences, so those erroneous
  assertions do not count as collisions. With both fields retained its
  single-value calculator instead abstains on all 24 worlds, including 12
  answerable ones. An annotation naming two fields cannot supply the missing
  comparison rule.

```text
For Aster, the tag is red.
For Aster, the tag is blue.
```

## Decimal conversion

Enumerate the exact integer gram keys 1 through 10,000, render kilograms
with three decimal places and replace only the net mass in the English
development conversion fixture. The accepted grammar admits all these
values. **175 of 10,000 outputs fail exact matching.** The first case,
`1.001 kg`, yields `1000.9999999999999` instead of `1001`. The original
two mass examples masked binary floating-point error. Reject this conversion
for exact output beyond the sampled values. Parsing the decimal digits as
scaled integers is a candidate correction. No parser or treatment changed
as part of these controls.
