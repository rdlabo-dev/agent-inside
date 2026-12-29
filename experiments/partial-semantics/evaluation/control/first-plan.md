# First decision with a native tool catalog

Freeze the inputs, paired comparisons and scoring before inference. This
is a separate follow-up to the [offline checks](evidence.md). It uses the
TypeScript SDK's actual initial request. Capture it before dispatch and
send only the synthetic request. No model proposal is ever executed.
This is a first-decision screen. Later corrections, final answers, total
task cost and application side effects are outside its scope.

Use gpt-6-luna with effort none through the benchmark ChatGPT session.
Run three repetitions and at most six concurrent requests. Reuse the
six-worker runner from the local live-oracle study at f18246f0. Sort by
the digest of the full request and repetition. Share identical requests
within each repetition across arms and questions. Reuse the first six
requests as a transport check. Retain all responses, malformed proposals
and transport errors. Never reroll an answer. Resume only outstanding
requests after a transport interruption.

## SC

Use all six original questions with all six read functions. Compare the
unmodified SDK request, literal type-suffix removal and the pilot's SC1
parentheses removal. The last two produce identical requests here.
Require one exact function and complete typed arguments on a valid
request. Require the single label `ask` with zero calls otherwise.
Keep wrong calls separate from abstentions and formatting errors.

Separately test six pairs. Hold the question constant and change only
one part of a field description. Each pair requires two different
arguments. Test mass, duration, attendance, price, local time and a
reference string. The suffix arm retains the distinction. Broad removal
produces identical requests with opposing gold values. Score that
response twice but charge only one actual request. Count both paired
wins and losses against full, plus pairs where **both** bindings work.

## E and K

Ask for a binary decision to allow a specific retry or a specific repair,
never a general authorization to act. Use every row of the ten E4 and
twelve K4 evidence controls. Send the facts and rule, withholding row
names, policy outputs and labels. Count unsupported allowances and
missed supported actions separately. Compare to the unchanged pilot, the
stricter host checks and a constant hold. Each group has only one positive.
The conservative repair criterion requires a single candidate even with
an explicit target. Show that case separately. A hold does not establish
what should happen next.

## Accounting

Per repetition, 12 original SC requests, 30 paired SC requests and
22 E/K requests give 64 physical requests for 76 model judgments.
Report input, cached input, output and elapsed time for the entire set
and per arm. Never add overlapping arm costs. Elapsed time includes
network and queue effects. Do not extrapolate to serial latency, invoices
or a production error rate. The same six paired structures and individual
positive cases recur across trials. No independent-sample inference or
shipping decision follows.
