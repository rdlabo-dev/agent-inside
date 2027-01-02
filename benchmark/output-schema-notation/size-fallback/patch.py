"""Run only in a disposable, initially clean checkout of the experiment."""

import subprocess
import sys
from pathlib import Path

here = Path(__file__).parent
arm = sys.argv[1]
if arm not in ("A", "B", "C"):
    raise ValueError(arm)
files = [
    "runtime/src/lib.rs",
    "runtime/src/python.rs",
    "sdk/typescript/core/src/runtime.ts",
    "sdk/typescript/core/src/provider.ts",
    "sdk/python/agent_inside/_agent.py",
    "sdk/python/agent_inside/providers.py",
]


def original(f):
    return subprocess.check_output(["git", "show", "HEAD:" + f]).decode()


sources = list(map(original, files))
if arm == "A":
    for f, s in zip(files, sources):
        Path(f).write_text(s)
    sys.exit()
lib, py, ts, provider, agent, providers = sources
renderer = (
    (here.parent / "renderer.rs")
    .read_text()
    .replace("text: &str", "root: &Value")
    .replace("let root: Value = serde_json::from_str(text).unwrap();", "")
)
lib = (
    lib.replace(
        "    pub fn describe(",
        """    pub fn typed(output: &str) -> Option<String> {
        fallback::smaller(output)
    }
    pub fn describe(""",
    )
    + "\nmod fallback {\n"
    + renderer
    + (here / "normalize.rs").read_text()
    + "\n}\n"
)
py = py.replace(
    '    #[pyo3(name = "describe")]',
    """    #[pyo3(name = "typed")]
    fn py_typed(output: &str) -> Option<String> {
        Self::typed(output)
    }
    #[staticmethod]
    #[pyo3(name = "describe")]""",
)
provider = (
    provider.replace("files, output, compact }:", "files, output, compact, typed }:")
    .replace("compact?: boolean", "compact?: boolean; typed?: ReadonlyMap<string, string>")
    .replace(
        "const schema = JSON.stringify(tool.outputSchema());",
        "const schema = typed?.get(name) ?? JSON.stringify(tool.outputSchema());",
    )
    .replace(
        "loadTurn().describe(description, schema)",
        "loadTurn().describe(description, typed ? (loadTurn().typed(schema) ?? schema) : schema)",
    )
)
condition = "omit === 'outputSchema'" + (" || omit === 'previousReads'" if arm == "C" else "")
ts = ts.replace(
    "              if (omit === 'previousReads')",
    """              if (request.outputs.size && (CONDITION)) {
                let candidate;
                try {
                  candidate = connection.prepare(cmd, question, visible, { files, output: outputSchema, typed: request.outputs });
                  if (selection) candidate.select(selection);
                } catch {
                  candidate = undefined;
                }
                if (candidate && !checkSize(candidate.bytes)) {
                  request = candidate;
                  limitReason = undefined;
                  break;
                }
              }
              if (omit === 'previousReads')""".replace("CONDITION", condition),
)
providers = providers.replace(
    '    return Turn.describe(description, compact_json(spec["outputSchema"]))',
    """    schema = compact_json(spec["outputSchema"])
    return Turn.describe(description, (Turn.typed(schema) or schema) if spec.get("_typed") else schema)""",
)
agent = agent.replace(
    "            def shrink(error):",
    """            saved_tools = None
            def shrink(error):
                nonlocal saved_tools""",
).replace(
    "                if not omit_optional(",
    """                if saved_tools is not None:
                    kwargs["tools"], saved_tools = saved_tools, None
                elif adapted and error.args == ("request_size",) and kwargs["system"] == cmd["generate"]:
                    specs = kwargs["tools"]
                    reads = any("previousReads" in row for row in kwargs["history"])
                    outputs = any("outputSchema" in spec for spec in specs.values())
                    key = Turn.request_omission(question_bytes, reads, outputs, False)
                    if outputs and key in KEYS:
                        saved_tools = specs
                        kwargs["tools"] = {n: dict(v, _typed=True) for n,v in specs.items()}
                        return True
                if not omit_optional(""".replace(
        "KEYS", '("outputSchema", "previousReads")' if arm == "C" else '("outputSchema",)'
    ),
)
for f, s, old in zip(files, [lib, py, ts, provider, agent, providers], sources):
    assert old != s, f
    Path(f).write_text(s)
