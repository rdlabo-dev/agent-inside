# Exact unit conversion

`unit-conversion@1` converts one public measurement when the request names it and
specifies a different unit. The field description supplies the original unit.
A shipment mass of 1,250 g yields `1.25kg`. Asking for the **net** shipment mass
leaves the request unchanged because the same record does not establish net mass.

Build the [local archives](../../README.md#run-the-experiment) and install
them with this checkout's SDK. Add `plugins: [unitConversion()]` to
`createAgent` in TypeScript, or `plugins=[unit_conversion()]` to `Agent` in
Python. Keep your existing model and lookup. A factory can narrow the
calculations to a **nonempty** list of distinct dimensions, chosen from
`length`, `mass`, `volume`, `duration` and `energy`. Omitting the list enables
all five. The factory snapshots the selection. Unknown names, duplicates, empty lists
and explicit null values fail at registration.
The filter controls calculations. Only install a trusted plugin that may
see the whole question and every eligible reading.

Try the same calculator without a model in the consumer app.

```js
import { unitConversion } from '@agent-inside/plugins';

const convert = unitConversion({ dimensions: ['mass'] });
const input = { field: 'w', description: 'Shipment mass (g)', values: ['1250'] };
function fact(question) {
  return convert.provideReadFacts({ question, ...input })?.[0];
}

console.log(fact('What is the shipment mass in kilograms?')); // 1.25kg
console.log(fact('What is the net shipment mass in kilograms?')); // undefined
```

```python
from agent_inside import ReadMeasurement
from agent_inside_plugins import unit_conversion

convert = unit_conversion(dimensions=["mass"])


def fact(question):
    reading = ReadMeasurement(question, "w", "Shipment mass (g)", ("1250",))
    result = convert.provide_read_facts(reading)
    return result[0] if result else None


print(fact("What is the shipment mass in kilograms?"))  # 1.25kg
print(fact("What is the net shipment mass in kilograms?"))  # None
```

The recognizer accepts a small set of English and Japanese requests for length,
mass, volume, duration and energy. It skips comparisons, multiple reads,
missing units and conversions that require rounding, such as one second to
minutes. Exactness refers to the public numeric value available to the host.
If the field reports fuel consumption per day in mL, a request for that
same daily quantity in liters can use a conversion. The plugin cannot derive
a daily rate from a total. It also skips “what was” requests because a change
of tense cannot establish the date of a reading.

The first 16 [offline cases](cases.json) expect six conversions and ten skips.
Four additional cases contrast present and past tense, and a reported daily
quantity with an unspecified total. Two expect a conversion and two a skip.
Four more cases cover length and energy, including unchanged units and
a request for power from energy. The installed-package tests cross all
five settings with all five kinds of measurements and mutate the original
settings after registration. The cases include equivalent numeric spellings
and test what reaches a
scripted model. They cannot establish live accuracy, token savings or speed.
