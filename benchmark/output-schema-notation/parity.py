import gzip
import json
import subprocess

from agent_inside.providers import _description

tasks = json.load(gzip.open("results/tasks.json.gz"))
defs = [d for t in tasks for d in t["defs"]]
descriptions = [_description(dict(description=d["description"], outputSchema=d["schema"])) for d in defs]
script = """
import {readFileSync} from 'node:fs';
import {format,normalize,arms} from './format.mjs';
const rendered=JSON.parse(readFileSync(0,'utf8')).map(text=>{
  const root=normalize(JSON.parse(text.split('\\nOutput: ')[1]));
  return Object.fromEntries(arms.map(a=>[a,format(root,a)]));
});
console.log(JSON.stringify(rendered));
"""
actual = json.loads(
    subprocess.check_output(["node", "--input-type=module", "-e", script], input=json.dumps(descriptions).encode())
)
assert actual == [d["hints"] for d in defs]
print(len(defs), "definitions passed via Python provider")
