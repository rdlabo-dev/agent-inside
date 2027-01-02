import json
import subprocess
import sys
from pathlib import Path

from agent_inside.providers import _description
from tau.unions import projections

catalog = json.loads(Path(sys.argv[1]).read_text())
defs = [d["schema"] for tools in catalog.values() for d in tools.values()]


def python_wire(s):
    return _description(dict(description="x", outputSchema=s)).split("\nOutput: ")[1]


script = """
import {base,render} from './design.mjs';
import {readFileSync} from 'node:fs';
const tool=JSON.parse(readFileSync(0));
console.log(JSON.stringify([tool.map(s=>JSON.stringify(s)),base.flatMap(t=>t.defs.map(d=>render(d,'Current')))]));
"""
wire, custom = json.loads(
    subprocess.check_output(["node", "--input-type=module", "-e", script], input=json.dumps(defs).encode())
)
drift = 0
for schema, js in zip(defs, wire):
    py = python_wire(schema)
    drift += py != js
    assert json.loads(py) == json.loads(js)
    assert projections(json.loads(py)) == projections(json.loads(js))
for js in custom:
    assert json.loads(python_wire(json.loads(js))) == json.loads(js)
print(drift, "provider byte differences before canonicalization", len(defs), len(custom), "equivalent schema objects")
