# Can the shortest question tree make outcomes worse?

## Design fixed before replay

Use [the existing planner](q-plan.mjs) with identical public-first schema order
`early, group, student` in Q2 (fixed), Q4 (greedy answer gain) and Q5
(minimum mean questions over equally likely remaining rows). Student status
is the personal field. The directory contains all eight binary assignments.
Each resolver may see only a complete directory and facts volunteered so far.
Only the simulator knows the user profile, refusal and profile weight.
A refusal ends elicitation immediately. A substantive answer requires unanimity
among matching rows. Report resolved codes and safe holds separately.
Count attempted questions even when refused. A student question is avoidable
in hindsight if flipping that field with both public values held fixed cannot
change the code.

- Gate rule. A discount requires student status and either early purchase
  or a group. Compare equal weights with a stress prior giving the student
  buying late and alone weight 17 and each other profile weight 1.
- Switch rule. For students use the group condition, otherwise use the early
  condition. Compare no refusals, universal refusal of student status, and
  three sets with half the users refusing. Those sets are students, users
  with matching public bits, and users with differing public bits. Separately
  let users volunteer both public fields when equal or when different, leaving
  the other half missing. Neither volunteering arm includes refusals.
- Exhaustive check. Compare Q5 against Q2 on all 256 Boolean directories.
  For each directory report uniform counts and concentrate the same weight
  of 17 on each of the eight profiles in turn. Compare attempts and avoidable
  personal questions independently. Repeat the comparison for answer coverage
  with universal refusal. Retain improvements, ties and reversals.

These are adversarial assumptions, not estimates of user behavior. No sampling,
live calls, prompt changes or SDK edits. A counterexample rules out a universal
guarantee. It does not establish how often the failure occurs in a real app.

## Reproduce

Run `node --test q-counter.test.mjs` and `node q-counter.mjs` with Node 24.
The second command emits all 27 contrasts and the complete sweep counts.
[Source](q-counter.mjs) uses the same estimator throughout. Q6 selects the
same questions as Q5, so no additional Q6 evidence is claimed.

## Results

The gate rule reverses the question ranking when the profile distribution
changes. The heavier profile must answer three questions under Q5 and only
two under Q2. Q5 starts with student status and discovers too late that
the user is buying alone and late. Q2 settles that case without asking for
student status. Weighting that profile nine times instead of once would
tie the two policies. Giving it weight 17 reverses the ranking.

| Rule and weights | Profiles by weight | Q2 questions | Q4 questions | Q5 questions | Q2 / Q4 / Q5 avoidable personal requests |
| --- | ---: | ---: | ---: | ---: | ---: |
| Gate, uniform | 8 | 22 | 14 | 14 | 0 / 2 / 2 |
| Gate, skewed | 24 | 54 | 62 | 62 | 0 / 18 / 18 |
| Switch, uniform | 8 | 20 | 20 | 16 | 0 / 0 / 4 |

All these paths resolve. Under the switch rule, Q5 always asks about
student status first. Q2 and Q4 ask the public questions first and can
avoid the personal question when the two public conditions agree.

| Switch scenario | Q2 and Q4 resolved / 8 | Q5 resolved / 8 | Q2 and Q4 attempts | Q5 attempts | Q2 and Q4 / Q5 personal requests |
| --- | ---: | ---: | ---: | ---: | ---: |
| All refuse | 4 | 0 | 20 | 8 | 4 / 8 |
| Students refuse | 6 | 4 | 20 | 12 | 4 / 8 |
| Matching public bits refuse | 8 | 4 | 20 | 12 | 4 / 8 |
| Different public bits refuse | 4 | 4 | 20 | 12 | 4 / 8 |
| Matching public bits volunteered | 8 | 8 | 12 | 8 | 4 / 4 |
| Different public bits volunteered | 8 | 8 | 12 | 12 | 4 / 8 |

Fewer attempts can reflect earlier refusals. No refused value was used.
Who withholds information matters even at fixed rates. With both public
fields missing for half the users, Q5 can either save four requests or
match Q2 while doubling personal requests. Each number here describes the
same eight profiles under a different observation policy.

### All binary directories

Counts compare Q5 with Q2. Smaller counts per directory are preferable
on each metric. The skew rows compare all eight heavy-profile choices
per directory. They are dependent contrasts.

| Metric | Q5 better | Equal | Q5 worse |
| --- | ---: | ---: | ---: |
| Uniform questions | 136 | 120 | 0 |
| Uniform avoidable personal requests | 0 | 224 | 32 |
| Skewed questions | 1,056 | 960 | 32 |
| Skewed avoidable personal requests | 0 | 1,792 | 256 |
| Holds when everyone refuses | 0 | 224 | 32 |

**REJECT** the claim that minimizing mean questions alone is sufficient
for choosing whether to ask for personal information. Public-first Q2 sets
a strong privacy comparator because it asks about student status only
after both public fields. A deployment decision still needs evidence on
permitted questions, user choice, refusal costs and the actual distribution
of missing fields. These counts do not establish a live model benefit or a
new authorization rule.
