# Attempts to overturn the findings

This extension was specified **after** scoring original G1 and before
inspecting localized scores or running these new calls. It is exploratory.
Use every operator, state and language, including English where triples
already lost. No choice depends on which rows passed.

## Does reversing the facts matter more than just asking twice?

For each of 540 language × operator × three-room-state tuples, rotate
through the four format/alias combinations by a prespecified index.
Make three fresh Luna calls with the identical base prompt, one with the
facts reversed and one with only the format changed. A sixth call
preserves the question but exchanges the instruction's T and F response
symbols. Decode that exchange before grading. Keep U fixed. This tests
dependence on the response convention. Randomize the six calls in each
block by SHA-256 seed 606. Compare disagreements to the first repeat.
A reversal flip rate close to same-input variability is insufficient
evidence of order sensitivity. A drop on swapping symbols weakens a claim
that scores isolate semantic understanding. This stress condition also
changes instruction difficulty. It cannot identify a model mechanism.

## Is the negative question confounded with the instruction language?

Recombine all 864 original negative inputs with localized instructions
only and with the declarative replacement only. Compare each to its
original and doubly changed counterpart. These are separate time windows.
The English control also rewords instructions. Only the symbol-swap arm
changes the meaning of T/F. The original scorer remains untouched.

## Can a favorable mean hide a loss?

For each original and localized contrast, rerun paired estimates without
each language and without each operator in turn. Also show each language,
operator and gold label alone. Record gains, losses, newly unsupported
assertions and exact answer flips. No subset replaces the full denominator.
Do not promote a method from these stress probes.

The extra 4,968 calls are budgeted at approximately 745,200 input and
24,840 output tokens using 150 and five per request. All six calls in
a block are distinct physical requests even when text repeats.
