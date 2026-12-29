# Ranking requests need both fields

The [audit table](rank-audit.csv) covers four pairs × two sides × three repetitions per arm. All arms obtained the same single observation on each matched trial. The requested reply was the winning code and its supporting measurement, in order. The ordinary SDK passed all 24.

## Read the recorded outcomes

Sum `taskPass` and `trials` by arm. Each row groups trials by the actual route and, where applicable, the offline replay. A dash means the column does not apply.

- `direct` ended the turn locally. Each `localPart` matched exactly one required field. H-MN returned only the code 5 times and only the measurement 9 times. P-H-MN did so 5 and 11 times. All failed despite the correct read.
- Every other route continued with the model. `omitted` had no plan. `syntax` and `schema` rejected the proposal at the indicated check. `open` left rendering to the model. H-MN passed 7 of 10 continuations and P-H-MN passed 7 of 8. P-B5L-MN continued on all 24 and passed 18. Neither compact arm can request two columns for direct rendering.

## Change only the sort shape

We replayed the decoded full plans on the original verified observations. All selected both fields. Two already had a flat sort and requested model rendering. Of the 22 rejected nested sorts, two wrapped a single key (`nested_one`). Twenty added the row ID in ascending order (`nested_id`), the executor's existing tie rule.

For these 22 only, replace `plan.sort` with `plan.sort[0]`. Preserve the filter, projection, direction, row limit, rendering and layout. Rerun the same executor and compare its entire direct text with the key. The `sortReplay=exact` rows total 20, including 16 recorded passes and 4 failures. The other two nested plans still required model rendering, with one recorded pass and one failure. The two untouched flat plans also split one and one.

This post-hoc check identifies four recorded failures with an exact local answer available under that change. It adds no live passes. The grouped counts support recounting the comparison. Replaying the original proposals requires the retained trial records.

## Can a valid full plan still omit the code?

Yes. This separate offline example asks for the ID and length of the longest section, separated by a comma. After [building the executor](../data.md), run this from `evaluation/synthesis`.

```sh
node --input-type=module <<'JS'
import { evaluatePlan } from '../planning/prototype/executor.mjs';
const columns = { id: ['string', 'Section'], metres: ['number', 'Length'] };
const tool = { output: { rows: [columns, 'Sections'], all: ['boolean', 'Complete'] } };
const receipt = { rows: [{ id: 'A', metres: 820 }, { id: 'B', metres: 300 }], all: true };
const layout = { list: 'rows', id: 'id', complete: 'all' };
const scalar = { aggregate: ['max', 'metres'], select: ['id'], render: 'scalar' };
const both = { sort: ['metres', 'desc'], take: 1, select: ['id', 'metres'], render: 'table' };
for (const plan of [scalar, both]) {
  const { state, text } = evaluatePlan({ ...layout, ...plan }, tool, receipt);
  console.log(state, text);
}
JS
```

Both proposals pass structural and evidence checks. The first prints `ok 820` because the [executor](../../planning/prototype/executor.mjs) gives the aggregate precedence. The second prints `ok A,820`, which includes both fields. The first output is correct for a question asking for the length alone. Validating the syntax and data cannot decide which question was asked. This example contributes no measured trials.
