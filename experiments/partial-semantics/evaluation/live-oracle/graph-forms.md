# Graph representation controls

[graph-forms.mjs](graph-forms.mjs) renders 48 standalone inputs per case. Run
`node --test graph-forms.test.mjs` before inference. The same question and
answer instructions follow each rendering. The disclosed triples are already
observed, with no generation, tools executed or answer labels supplied by
the renderer. G56 adds a separately calculated result from those observations.
Only G7 measures end-to-end agent behavior.

## G2. Encoding and names

| Arm | Direct rendering | With a single level of aliases |
| --- | --- | --- |
| G20 | One sentence per observation | G20a |
| G21 | Short phrase | G21a |
| G22 | JSON object with named edges | G22a |
| G23 | JSON array of triples | G23a |
| G24 | Pipe-separated triples | G24a |
| G25 | Adjacency list with property and value pairs | G25a |
| G26 | Nested object with an array per property | G26a |
| G27 | AMR-inspired nodes with quoted role values | G27a |
| G28 | Local alias resolution, then a table with localized headings | — |
| G29 | Local alias resolution, then a sentence per subject | — |

Compare each suffixed arm to its direct counterpart to isolate the cost
of the additional references for that format. Compare formats against
G20 within each naming condition. G25, G26 and G29 group by subject,
so their effect includes this change of locality. Arrays of values retain
duplicates and contradictions. G27 is a serialization experiment and
does not use a linguistic AMR parser. No representation receives padding.

## G3. Depth

G30 is the direct triple control. G31, G32, G33 and G35 introduce one,
two, three or five links for each entity, including entities appearing as
values. G3r resolves the five-link chain locally. Its resulting text must
equal G30 byte for byte. Compare against G35 for the cost of unresolved
links and against G30 to check variability or reuse. A wrong T/F/U answer
alone cannot establish a specific reference error.

## G4. Order and identifiers

G40 starts with the alias definitions and then the facts in their original
order. G41 reverses all rows. G42 shuffles deterministically. G43 and G44
group by subject and predicate. G45 stably moves relevant observations and
their definitions to the front. G46 and G47 visit outgoing edges in breadth-
and depth-first order, following references into each disconnected component
in first-appearance order. In each split, grouping by predicate leaves
72 of 100 prompts unchanged from G40. G46 and G47 are identical on 92
of 100. Only eight cases per split directly contrast those traversals.

G48 uses readable names and G49 uses eight hexadecimal digits, both with
the original G40 ordering. G40 through G47 use short sequential names.
The shuffle sort key and random IDs use independent SHA-256 hashes of the
JSON array of seed string `606`, case ID, axis (`order` or `id`) and
zero-based index. The same case uses the same permutation across repeats.
Use the paired response-change rate against G40, including wrong-to-wrong
changes. Repeats and unchanged inputs also capture generation variation.

## G5. Additional information

| Arm | Content |
| --- | --- |
| G50 | Original sentences |
| G51 | Original and all triples |
| G52 | All triples alone |
| G53 | Original and restatement grouped by subject |
| G54 | Original and relevant triples |
| G55 | Original and relevant restatement grouped by subject |
| G56 | Original and a local calculation |

A trailing `v` exposes the same read-only definition with tool choice
disabled to isolate visibility. It changes no question or observations.
Compare G51 with G53 and G54 with G55 for format at a common evidence
set. Compare G54 with G51 and G55 with G53 for selection. Compare G56
with G50 for adding a calculation. Make comparisons within visibility
conditions, then compare each pair of otherwise matching visible and
hidden arms. Empty selections add no text in G54 and G55. Input sizes within 5% of the control form a secondary subset.
Restrict conclusions to supported structures and report the number of
matched cases. The same facts appear in multiple panels and repeated
prompts provide no new independent tasks.

## Overlap check

Per repetition, the 4,800 logical requests in each split contain 3,903
distinct within-case bodies in development and 3,902 in confirmation,
including tool definitions. For example G24 equals G30 and G24a equals
G31 and G40. Recount before using either number for cost estimation.

```sh
node --input-type=module <<'JS'
import { cases } from './graph-data.mjs';
import { arms, render } from './graph-forms.mjs';
for (const split of ['dev', 'confirm']) {
  const counts = cases(split).map(c => new Set(arms.map(arm => JSON.stringify(render(c, arm)))).size);
  console.log(split, counts.reduce((sum, n) => sum + n, 0));
}
JS
```
