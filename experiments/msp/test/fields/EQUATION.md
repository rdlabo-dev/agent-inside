# Single conversion follow-up

After observing the original role experiment, keep the 388 results unchanged.
The conversion trial has its own precomputed schedule and no shared observations
with the earlier trial. SHA-256 of compact JSON, before a final newline, is
`caba6c30652e53dec12693ded63ca4b08558f963a33282e408a470598321cb89`.
Keep all 354 unique observations (including failed or slow calls). Treat every
request as a synthetic final answer. Reuse the same model, sampling,
instructions, read values and ordering procedure as in the role experiment.
No model processes a field, judges a response or decides on conversion.

- 16 new synthetic questions, including 10 cross-unit cases, two same-unit
  controls, two insufficient definitions and two disagreements. This is the
  primary set. Compare the verbatim prefix against the same prefix with an
  exact identity added. The other variants are exploratory.
- The three workshop questions and 12 earlier length questions are repeat
  probes. Keep these two groups separate. Never use these for a new estimate
  on unseen data.
- main has no description. fields is the unmodified field text. full is
  the full description and output schema. convert adds the identity to
  fields. short combines the same identity with the compact field. flat
  uses the original field in a flat dotted-key object. lean does the same
  for short. Identical wire inputs share observations only within the same
  question and repetition. Nothing is added after the user message.
- Only consider one visible scalar field and one tool. Keep the definition
  intact when the schema cannot be parsed, another field could supply a
  qualifier, no conversion is needed, or there is no single recognized
  measurement. No answer, product ID, polarity or threshold direction is
  added. Do not read the expected answer or an authored condition.
- Check exact ordered answers (NFKC, case and whitespace folded), unsupported
  assertions, needless abstentions, paired gains, losses, input, output,
  sum, median and p95. Compare the full sample, including failures to
  extract an identity. List explicit host-supplied comparisons separately.
  Small synthetic samples support feasibility checks only.
