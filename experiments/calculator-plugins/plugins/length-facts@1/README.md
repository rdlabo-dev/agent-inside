# Check a length for each read

`length-facts@1` checks a single bound against each public length, in read
order. The caller must already know which objects the reads describe. At a
threshold of 120 cm, 120 mm fails and 1,200 mm passes. Asking for **over**
120 cm excludes the second rope too.

Build the [local archives](../../README.md#run-the-experiment) and install
them with this checkout's SDK. Add `plugins: [lengthFacts()]` to `createAgent`
in TypeScript, or `plugins=[length_facts()]` to `Agent` in Python. Keep your
existing model and lookup. Only install a trusted plugin that may see the
full question and every eligible reading.

Try the bound directly in the consumer app without a model.

```js
import { lengthFacts } from '@agent-inside/plugins';

const plugin = lengthFacts();
const reading = {
  field: 'length',
  description: 'Total length of the rope in millimeters.',
  values: ['120', '1200'],
};
function facts(question) {
  return plugin.provideReadFacts({ question, ...reading });
}

console.log(facts('at least 120 cm')); // ['length(cm)>=120: false', 'length(cm)>=120: true']
console.log(facts('Is the combined length at least 120 cm?')); // undefined
```

```python
from agent_inside import ReadMeasurement
from agent_inside_plugins import length_facts

plugin = length_facts()


def facts(question):
    return plugin.provide_read_facts(
        ReadMeasurement(question, "length", "Total length of the rope in millimeters.", ("120", "1200"))
    )


print(facts("at least 120 cm"))  # ('length(cm)>=120: false', 'length(cm)>=120: true')
print(facts("Is the combined length at least 120 cm?"))  # None
```

The recognizer covers a small set of English and Japanese phrases. It uses the
unit in the field description and skips same-unit arithmetic. When the user asks
about usable length but the field reports total length, it flags the missing
measurement. For a requested piece, it can give the converted length without
deciding availability. It never totals, ranks or selects the reads.

An earlier version carried a bound past a correction to diameter. The prototype
then skipped multi-clause questions and limited the text after Japanese nouns.
This also skips legitimate requests with an introductory sentence. During this
port we found that `今の残りから120cm取れますか間違えた直径で` still produced a
length conversion after the user corrected the request. This version accepts
only `取れますか`, `取れる` or `取れます` as the complete ending of that form
and skips the corrected request. See the [regression tests](tests.rs).

Review exposed another failure. A size in “check the diameter of the 120 cm
piece” triggered a length conversion. The same happened with an unrelated
Japanese subject before `から`. A piece request now needs an explicit cutting
or supply question in English or a reference to the remaining stock in
Japanese. Other wordings can be missed.

The first 16 [offline cases](cases.json) include five follow-ups added after
the original correction failure. Eight expect 12 notes in total and eight
expect no notes. Five additional regressions cover the piece requests above.
Two expect a conversion and three expect none. These cases check the input
of a scripted model. Live accuracy, token cost and latency remain unmeasured.
