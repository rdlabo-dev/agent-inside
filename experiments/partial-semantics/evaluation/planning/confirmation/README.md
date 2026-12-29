# Independent confirmation inputs

Run `node check.mjs` here with Node 24. Pass an ID such as `node check.mjs vR014a` to inspect a question with its tools, simulated responses, private annotation and independently constructed key. No installation, model or network is needed.

The [generator](build.mjs) exports `make()`. It returns `cases` and a separate `gold` map. The [reference](key.mjs) works from the request parameters and synthetic records, independently of the evaluated calculator. Each language contributes 50 questions. Each of the ten new domains contributes ten pairs, with six fixed, two reasoned, one free and one clarification pair. The topics are astronomy, weaving, puzzles, roasting, lapidary, broadcasting, instrument making, glassblowing, aquaria and robotics.

Keep the host's store, private annotation, ID, grading labels and key out of the model's input. Only public tool definitions and the user's actual turns are initially visible. Evidence enters through a matching permitted read. The supplied-plan arm has the result calculation and output format. It cannot choose the source, change an argument, or see a result ahead of the read.

Of 100 pairs, 70 change the wording and 30 change only the observations. There are 170 distinct requests. Twenty questions require a clarification without access, 160 require one read, and 20 require a chain of three. Each arm ran three times per question per model. No response was shared across arms in this panel.

The [range audit](../critique-ranges/README.md) explains four cases where a null did not determine the answer, and a questionable statistic in 31 pairs. All stay in the main analysis. See [the results](../confirmation.md) and [the separate challenge](../counterpanel/README.md).
