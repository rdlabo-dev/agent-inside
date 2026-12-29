# Challenge plan for V3 and V4

The pilot at `4cc44669` is known. Its answer counts alone cannot rank
methods. Direct + links beat full on three questions and lost on one.
It received the same prompt as checked Top 2 on 16 questions. Two of
its three additional exact answers came from those identical prompts.

Freeze this plan, the generator and scoring rules in Git **before** new
model calls. This is an internal stress test, with deliberately selected
failure modes. It is neither random traffic nor a blind external benchmark.

## What would change the conclusion?

- Repeat the full comparison. Keep the pilot separate, including the
  multi-price answer that failed verbatim formatting. Compare the same
  questions using source IDs to remove the need to copy and format text.
  If an advantage ties or reverses across formats or repetitions, call
  it unstable. Even consistent wins here cannot establish prevalence.
- Compare direct + links against **every** alternative on each panel.
  Report wins, losses, both right, both wrong and how many wins and
  losses involve identical prompts. Compare V3 and V4 separately. Show
  the effect of omitting each source family in turn on the comparison
  with full. Keep all questions in the primary table. Never pool panels.
- A lost necessary record disqualifies a projection as a universally
  safe replacement, even when average accuracy improves. Separately
  count extra inputs, omitted visible facts, extra outputs and unknowns.
  An irrelevant input is not itself an incorrect answer. All records
  here are synthetic and already disclosable. No action is available.
- Attribute evidence loss to selection and omissions of surviving
  evidence to the answer stage. Score an exact set once, in any order,
  without duplicates. Unavailable facts cannot win by guessing. Count a
  failed call or malformed reply as failed. No forgiving regrading.
- Retain CLI input, cached input and output tokens and elapsed time.
  Sum physical calls once, and report method totals as costs in isolation.
  Do not infer billing or performance from shared calls.

## New measurements

| Panel | Questions | Methods | Distinct prompts |
| --- | ---: | ---: | ---: |
| Repeat verbatim | All 18 original | 4 | 44 |
| Select source IDs | Same 18 | 4 | 44 |
| Challenge with IDs | 16 variants | 7 | 55 |

The four arms are full, direct, direct + links and checked Top 2 + links.
On [new examples](objections.mjs) add three controls. Nearest + links
keeps the two best typed cosine results without checking containment,
then expands their links. Direct first moves complete matches and their
dependencies ahead of the remaining records. Ranked full sorts all
records by typed cosine. Both order controls retain everything. Ties
keep source order. IDs always denote original source positions.

Each new condition has one V3 and one V4 example. Wide tests more than
two valid matches. Missing removes an edge. Stale supplies an outdated
edge or state. Partial removes a matching feature. Short and long give
the same question and text twice, switching extra metadata between
required and irrelevant matches. These twins count as one family each
when interpreting generality. Narrow asks for one fact despite broader
dependencies. Unknown has no answer. Include English and Japanese.
Expected IDs come from the questions and records, outside the projector.

Run exactly one new draw per distinct prompt. Reuse the answer across all
identical prompts, including twins. Order by SHA-256 of the actual prompt.
No method name, label, graph or digest goes to the model. The 143 calls
account for all 256 cells. Retain all attempts without performance-based
stopping or selective retries. Use the pilot's ChatGPT login via Codex
CLI 0.180.0, gpt-6-luna, low effort, ephemeral read-only sessions and at
most three workers. The first request checks availability. Stop on an
unavailable account or model. Keep the previous pilot log unchanged.

## Systematic offline checks

On all 18 original questions, keep the text and labels fixed. Remove
each individual query atom, each individual record atom and each
individual edge in turn. Add each absent directed edge between distinct
records in turn. Reverse input order with remapped identities and links.
Do not combine faults or pick successful subsets. Report each family of
perturbations separately, including irrelevant changes. Count both how
many variants lose evidence and how many source questions can lose it.
Check retention and extra records independently of model behavior.

## Freeze and run

From this directory with Node 24.17.0, check the count and plan digest.

```sh
node challenge.mjs
node challenge.mjs plan | shasum -a 256
```

The plan digest is `f14c6b0aa632820c416a2f3662aea416f8260c48342bf7b9a6e18cfd0a5404cd`.
Only the following command uses the account and sends synthetic prompts.
Use a new path for any further run.

```sh
node challenge.mjs live challenge.jsonl
```
