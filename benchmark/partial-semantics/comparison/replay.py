"""Compare public hook outputs from local packages without invoking a model."""

import csv
import json
import shutil
import subprocess
import sys
import tarfile
import tempfile
import zipfile
from pathlib import Path

from agent_inside import BeforeGenerateInput, PluginRead, PluginTool

HERE = Path(__file__).resolve().parent
PACKAGES = HERE.parents[2] / "plugins/dist/packages"


def cases():
    for dimension, rows in json.loads((HERE / "panel.json").read_text()).items():
        for i, (label, value, question, *gold) in enumerate(rows, 1):
            yield (
                dimension,
                i,
                question,
                "lookup",
                "Read item",
                {"n": [label, value]},
                ("n", *gold) if gold else None,
                None,
            )
    with (HERE.parent / "measurement-cases.csv").open() as source:
        for row in csv.DictReader(source):
            if row["calculator"] != "length-facts":
                continue
            expected = (row["expected_field"], row["expected_fact"]) if row["expected_fact"] else None
            previous = (row["observed_field"], row["observed_fact"]) if row["observed_fact"] else None
            yield (
                "legacy",
                row["id"],
                row["question"],
                row["tool"],
                row["description"],
                json.loads(row["measurements"]),
                expected,
                previous,
            )


def lookup(question, name, description, fields):
    properties = {key: dict(type="number", description=label) for key, (label, _) in fields.items()}
    tool = dict(
        name=name,
        description=description,
        inputSchema={"type": "object"},
        outputSchema=dict(type="object", properties=properties),
    )
    return dict(question=question, tool=tool, result={key: value for key, (_, value) in fields.items()})


def python_notes(check, question, tool, result):
    public = PluginTool(
        name=tool["name"],
        description=tool["description"],
        input_schema=tool["inputSchema"],
        output_schema=tool["outputSchema"],
    )
    read = PluginRead(tool=public, args={}, result=result)
    output = check(
        BeforeGenerateInput(question=question, step=1, tools=(), answer_only=True, get_reads=lambda: (read,))
    )
    return [[note["read_index"], json.loads(note["text"])] for note in output["notes"]] if output else []


def replay(folder, inputs):
    (archive,) = (PACKAGES / "plugins").glob("*.tgz")
    (wheel,) = (PACKAGES / "measurement-comparison").glob("*.whl")
    with tarfile.open(archive) as npm:
        npm.extractall(folder / "node_modules/@agent-inside", filter="data")
    (folder / "node_modules/@agent-inside/package").rename(folder / "node_modules/@agent-inside/plugins")
    with zipfile.ZipFile(wheel) as package:
        package.extractall(folder)
    sys.path.insert(0, str(folder))
    from agent_inside_measurement_comparison import measurement_comparison

    check = measurement_comparison().hooks.before_generate
    shutil.copy(HERE / "compare.mjs", folder)
    node = subprocess.check_output(["node", "compare.mjs"], cwd=folder, input=json.dumps(inputs), text=True)
    return json.loads(node), [python_notes(check, **item) for item in inputs]


def observed(notes):
    if not notes:
        return None
    ((index, note),) = notes
    calculation = note["calculation"]
    assert index == 0 and calculation["plugin"] == "measurement-comparison"
    return calculation["field"], calculation["fact"]


def main():
    rows = list(cases())
    inputs = [lookup(*row[2:6]) for row in rows]
    with tempfile.TemporaryDirectory() as directory:
        ts, py = replay(Path(directory), inputs)
    with (HERE / "results.csv").open("w", newline="") as output:
        writer = csv.writer(output, lineterminator="\n")
        writer.writerow(["panel", "id", "expected", "typescript", "python", "status", "changed_from_legacy"])
        for (panel, key, *_, gold, previous), left, right in zip(rows, ts, py, strict=True):
            actual = observed(left)
            status = "correct" if gold == actual else "miss" if not actual else "wrong" if gold else "false-positive"
            changed = previous != actual if panel == "legacy" else ""
            cells = [json.dumps(item, ensure_ascii=False) if item else "" for item in (gold, actual, observed(right))]
            writer.writerow([panel, key, *cells, status, changed])
    assert ts == py, "SDK outputs differ; inspect results.csv"


if __name__ == "__main__":
    main()
