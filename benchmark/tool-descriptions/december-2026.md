# Tool description experiments in December 2026

[January follow-up with field descriptions](README.md)

The default kept the input schema in `parameters` and appended the full output schema to the description of a typed lookup. The default had the most successes in two live experiments and tied for first in a third under our scoring criteria. That tie depended on one disputed answer. Some shorter prompts saved substantial tokens, but they also lost successful tasks.

The [TypeScript adapter](https://github.com/rdlabo-dev/agent-inside/blob/474c90e28f0ab4af22ee494d1afb5d832f9be055/sdk/typescript/core/src/provider.ts#L80-L87) passes the input schema to the model for calling the tool. The [shared runtime](https://github.com/rdlabo-dev/agent-inside/blob/474c90e28f0ab4af22ee494d1afb5d832f9be055/runtime/src/lib.rs#L87-L92) adds an `Output:` line for constrained results. App authors can use their existing schemas without repeating them in prose.

## What changed

Each experiment varied the information available **before** a tool call. The app's description, callable parameters, validation and result handling stayed fixed. An input hint repeats information the model already receives. Omitting the output hint still lets the model see the result after a call.

## Selected results

Each row covers the same 54 confirmation questions, asked three times each. **Compare rows within each experiment.** The default was measured again each time. Seconds and tokens are means per attempt, including failures. A small difference in success counts can reflect run-to-run variation.

| Experiment | Hints shown to the model | Successes / 162 | Seconds | Tokens | Tokens per success |
| --- | --- | ---: | ---: | ---: | ---: |
| Content | Default | 130 | 4.97 | 12,730 | 15,864 |
| Content | Output names only | 126 | 5.30 | 6,861 | 8,821 |
| Content | Input names only | 127 | 4.86 | 6,592 | 8,409 |
| Content | No hints | 121 | 5.07 | 6,316 | 8,456 |
| Placement | Default | 126 | 4.97 | 12,622 | 16,229 |
| Placement | Both schemas as two lines in each description | 125 | 5.13 | 18,648 | 24,168 |
| Placement | Both schemas as JSON in the shared prompt | 111 | 4.92 | 18,081 | 26,389 |
| Placement | Input schema and output names in the shared prompt | 119 | 4.61 | 10,906 | 14,847 |
| Encoding | Default | 127 | 4.89 | 12,622 | 16,101 |
| Encoding | Both schemas as two lines in each description | 124 | 5.01 | 18,519 | 24,194 |
| Encoding | Both schemas as JSON in each description | 125 | 5.07 | 18,505 | 23,982 |
| Encoding | Input schema and output names as JSON in each description | 124 | 4.97 | 12,442 | 16,255 |
| Encoding | Both schemas under a JSON `schema` key in each description | 127 | 5.32 | 18,573 | 23,691 |

**Content.** Keeping only output field names saved 46% of tokens per attempt. It gained two successes and lost six against the default. Names can hide distinctions. For example, both dispatch and delivery lookups returned `timestamp`, but their field descriptions identified different events.

**Placement.** A quick failure can look fast. With both schemas in the shared prompt, mean time fell slightly relative to the two-line version, but total seconds per success rose from 6.65 to 7.18. Moving the hints also changed their formatting.

**Encoding.** With both schemas in the description, JSON and two labeled lines differed by one success and 14 tokens per attempt. Nesting both schemas under `schema` matched the default's success count but took 47% more tokens per attempt. Three trials failed only with the default and three failed only with nested JSON.

In the encoding experiment, 136 answers received two independent assessments. The assessments differed on four answers. We marked one disputed answer from the nested JSON variant as a failure because it claimed a page was published without supporting tool evidence. Counting it as a success would put nested JSON at 128 of 162, one ahead of the default.

## How to read the data

The [aggregate CSV](results.csv) includes every variant and separates pilot and confirmation results. `lines` uses labeled text, `json` uses sibling `input` and `output` keys, and `nested_json` wraps those keys in `schema`. Names are deduplicated field paths, comma-separated in text and listed in an array in JSON. Gains and losses pair each question and repetition with the default in the same experiment and phase.

On December 27, 2026, we ran `gpt-6-luna` with low reasoning effort through the ChatGPT benchmark relay, with six concurrent workers. The content experiment used [02d29a10](https://github.com/rdlabo-dev/agent-inside/commit/02d29a1077fd7374529e697ebd362fa7107097c6). Placement and encoding used [474c90e2](https://github.com/rdlabo-dev/agent-inside/commit/474c90e28f0ab4af22ee494d1afb5d832f9be055). We rotated variant order and reused 60 synthetic Japanese questions across the experiments, covering reservations, shipping, operations and expenses. Six questions were reserved for the pilot. The 23 variants across the three experiments produced 414 pilot and 3,726 confirmation trials.

We scored the final answer and tool evidence against task-specific criteria. Ambiguous answers were checked with variant names hidden. Tokens include cached input and generated output across all steps. Per-success figures divide the totals for all attempts by the number of successes. We did not measure price.

These are local experiments on one model. The aggregate data supports comparison, but the original fixtures and runner are outside this repository. Two reservation questions required details the fixtures could not provide and stayed in the counts. A relative-date error affected one content pilot question and was fixed before the later experiments. One encoding request failed with HTTP 502 before returning usage. We reran that unscored attempt and excluded the interrupted request from timing and usage.
