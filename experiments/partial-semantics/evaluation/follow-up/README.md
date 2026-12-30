# When does an observation support an answer?

**Keep the observation with its source. Abstain when its role is unknown.** The [original finalists](../synthesis/README.md) all needed extra application declarations. We withdrew the selection. Repeating the schema, inferring a field and calculating on a known field are separate interventions. See the [research log](../record.md) for the live comparisons and earlier decisions.

## The same value can support different claims

A meter reports 240 cm for every length at least 240 cm. If the reading is exact up to the cap, it proves at least 2.4 m. It cannot establish greater than 2.4 m or an exact length. Rounding before applying the cap also removes the lower-bound guarantee. A numeric schema maximum alone says nothing about that process.

An earlier interval prototype agreed with independent rational arithmetic on 8,736 interval cases and 121,275 unit and value checks, including abstentions. Widening intervals in 190,008 checks never reversed an answer or created a new answer from uncertainty. These were closed arithmetic tests. They supply no estimate of intent recognition. The prototype for these measurements predates the smaller experiment in #606.

In a separate synthetic [print log](print.json), the same two-sided jobs qualify with either fewer than eight or at most eight discarded sheets. They account for **2,790 printed sides or 1,395 sheets**. The two Chinese questions specify different totals. The parser returns the same nonempty graph. Both sums are arithmetically correct.

## Which facts can go missing?

[80 pairs](pairs.jsonl) cover 160 existing table questions in English, Japanese, Spanish and Chinese. 60 pairs share the observed tool, arguments and result. Their requests all contain a distinguishing phrase. Of these, 22 share a nonempty graph, 22 have no graph on either side and 16 have different graphs. The other 20 pairs keep the request fixed and change the receipt. Six have an incomplete list on one side, nine have a missing value and five change a required basis such as currency. Asking the user to repeat the request would not restore the missing application fact.

Each variant assumes all other roles and the response format are known. The correct interpretation belongs to the candidates by construction. The harness compares typed results on one complete authorized read. It withholds an answer if any required calculation fails or disagrees.

| What was hidden | Results still determined | Limitation |
| --- | ---: | --- |
| Nothing | 140/160 | 20 receipts cannot justify a result |
| Inclusion of the boundary | 37/156 | Four equality-only questions are outside this test. Eleven of the 37 have another question with the same nonempty graph and a different answer |
| Boundary and whether to keep or remove the matches | 1/156 | Different sets happened to sum to 11. All nine one-row increments removed agreement |
| Boundary and scope of negation | 0/156 | A comparison cannot specify the operation |
| AND versus OR | 9/160 | All nine request a ranked list |
| Any Boolean function of both inputs | 0/160 | The 16 possibilities cover only those two inputs |
| Which numeric column to sum | 0/57 | The correct column gives 46 answers. Five tasks sum the column used to filter |

For a fixed ordering and tie break, compare the first K mandatory rows with the first K of all possible rows. When these ordered lists agree, adding any subset of optional rows preserves the answer. Of the 44 ranking tasks, nine allowed this check. Also hiding the boundary leaves five, changing the tie break leaves two, and hiding either the order or K leaves zero. These are separate changes. The guarantee requires a complete set of possible rows. An omitted third condition can invalidate every comparison.

### Local checks after the first read

[Replay totals](replay.csv) cover 80 questions × three repetitions for each of development Luna, evaluation Luna and evaluation Terra. A local answer replaces later requests only after the first recorded read, with all other outcomes and their costs kept. No new inference. For evaluation Luna, the ordinary SDK passed 173/240 with 528,309 tokens. Supplying every fact except boundary inclusion gave 203/240 with 444,768 tokens. Also hiding whether to keep the matches gave 173/240 with 524,919 tokens. Hiding only AND versus OR gave 188/240 with 491,322 tokens. Only one of the nine stable ranking questions had a comparison in its actual parsed graph. End-to-end speed under automatic recognition remains unknown.

### A question before a lookup

The [dialogue ledger](dialog.csv) contains three repetitions of 60 questions per run. On each 60-question panel, 10 require a date question before any lookup, 10 state a date and 40 rely on earlier user turns. Asking whenever the latest message lacks a date would repeat 40 questions unnecessarily.

On the 30 missing-date attempts in the Luna evaluation, the SDK read first in all 30 and asked afterwards in 14. It made 33 reads, 60 model requests and used 43,898 tokens. Seventeen first reads contained a calendar date absent from the user's request, three identical to the schema example. With the missing field supplied by the experiment, C4 asked before reading on all 30 and did not add a question on any of the other 150 attempts. The task ends at clarification. The user's reply and completion of the lookup were not measured.

Terra made no premature reads. The original grader accepted 29/30 questions. One valid clarification included an example date, which the grader rejected. Scores are preserved. Development Luna passed 4/30 and accessed the service in 26/30. No real business service was involved.

## Other offline controls

- On 84 history questions the last observation included every required row in 13 cases. The last three covered 32, the last per tool, definition and input covered 79 and all eight covered 84. These are evidence checks, not answer scores.
- Translating the request to English first raised correct vocabulary-and-type column choices from 16 to 26 in 64 cases but left 17 mistakes. Correct proposals on a separate conversion set fell from 25 to five. We did not add a translation call.
- A field matcher produced ten correct proposals on 208 new Japanese and English questions, abstaining on 94 of the 104 answerable cases. A separate challenge could not distinguish a requested route from another route with the same numeric result. Do not use numerical agreement to confirm a field binding.

## Check the published evidence

From `experiments/partial-semantics` with [the archived build requirements](../../README.md#try-it-locally), run these commands offline.

```sh
node build.mjs
node evaluation/oracle/summarize.mjs
node evaluation/follow-up/check.mjs
```

The [check](check.mjs) reparses the pairs, recomputes the print example, verifies the recorded decision counts, cross-checks dialogue results against the [previous paired ledger](../oracle/paired.jsonl) and checks replay accounting. The published data contain synthetic questions, recorded decisions and counts. They omit raw provider traffic. Rechecking the totals does not independently repeat inference or the full semantic annotation process.

- In each pair, a and b follow the questions in order. A null decision means abstention. A missing key means the test did not apply. A question mark in the key indicates insufficient evidence. Manual cues were marked after the run and kept out of the parser.
- The edge prefix varies boundary inclusion. flipP negates the comparison, flipB negates the second condition, invert negates the full expression and scope allows those three alternatives and the original. connector switches AND and OR. usesBoth enumerates rules depending on both inputs and any covers all 16 functions. The rank attributes vary additional assumptions one at a time.
- In the dialogue ledger passed, asked, reads, calls and tokens describe the original run. The final three columns describe an archived control. Empty control cells mean no corresponding observation. Terra used All and has no isolated C4 run in this export.
- Replay gains are percentage points, savings are percentages and the low and high columns are exploratory 95% intervals from 4,000 paired resamples of the 40 task pairs. Repetitions stay inside their pairs. No cost is assigned to supplying the correct interpretation.
