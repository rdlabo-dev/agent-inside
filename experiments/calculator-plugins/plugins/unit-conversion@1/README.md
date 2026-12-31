# Exact unit conversion

`unit-conversion@1` converts one public measurement when the request names it and
specifies a different unit. The field description supplies the original unit.
A shipment mass of 1,250 g yields `1.25kg`. Asking for the **net** shipment mass
leaves the request unchanged because the same record does not establish net mass.

After building the [experiment](../../README.md), run either example from its
root. The Node import resolves to the local package.

```js
import { install } from '@agent-inside/plugins';

const calculate = install(['unit-conversion@1']);
const reads = [{
  name: 'readShipment',
  properties: { w: { type: 'number', description: 'Shipment mass (g)' } },
  value: { w: 1250 },
}];

console.log(calculate({ question: 'What is the shipment mass in kilograms?', reads })[0].fact); // 1.25kg
console.log(calculate({ question: 'What is the net shipment mass in kilograms?', reads })); // undefined
```

```python
from calculators import install

calculate = install(["unit-conversion@1"])
reads = [{
    "name": "readShipment",
    "properties": {"w": {"type": "number", "description": "Shipment mass (g)"}},
    "value": {"w": 1250},
}]

print(calculate({"question": "What is the shipment mass in kilograms?", "reads": reads})[0]["fact"])  # 1.25kg
print(calculate({"question": "What is the net shipment mass in kilograms?", "reads": reads}))  # None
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
These cases include equivalent numeric spellings and test what reaches a
scripted model. They cannot establish live accuracy, token savings or speed.
