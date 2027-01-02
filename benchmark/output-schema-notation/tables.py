import csv
from pathlib import Path

from offline import out


def read(name):
    return list(csv.DictReader((out / (name + ".csv")).read_text().splitlines()))


summary = read("summary")
paired = read("paired-comparisons")
sizes = {r["arm"]: r for r in read("size")}
lines = [
    "# Results by experiment",
    "",
    "Each column uses all completed attempts including failures. Percentages use eligible rows. A dash means no eligible observations. Definitions are local o200k estimates. Usage and latency are per trial. Sizes are differences from the temporary baseline for rendering normalized nodes only.",
    "",
]
metrics = [
    ("n", "Trials"),
    ("questions", "Question conditions"),
    ("successes", "Successes"),
    ("success", "Success %"),
    ("first_success", "First success %"),
    ("selection", "P1 %"),
    ("plan", "P2 %"),
    ("interpretation", "P3 %"),
    ("handoff", "P4 %"),
    ("exact", "P5 %"),
    ("structure", "Structural signals %"),
    ("array_error", "Array signals %"),
    ("optional_error", "Optional assumptions %"),
    ("type_error", "Type signals %"),
    ("hint", "Hint tokens"),
    ("definition", "Tool definition tokens"),
    ("initial", "First input"),
    ("input", "Input"),
    ("output", "Output"),
    ("total", "Total"),
    ("tokens_per_success", "Tokens per success"),
    ("calls", "Tool calls"),
    ("llm", "Model calls"),
    ("retries", "Repeated proposals"),
    ("recovery", "Recovery %"),
    ("ms", "Latency ms"),
    ("delta_inline", "Inline Core JS delta in bytes"),
    ("delta_wasm", "Wasm delta in bytes"),
]


def display(value, label):
    if value == "":
        return "—"
    if label.endswith("%"):
        return f"{100 * float(value):.2f}"
    return f"{float(value):.3f}".rstrip("0").rstrip(".")


for group, title in zip(
    ["all", "1", "2", "3", "4", "5"],
    ["Combined", "Original questions", "Structure", "Types", "Catalog size", "Conversation history"],
):
    group_rows = [r for r in summary if r["group"] == group]
    lines.extend(["## " + title, "", "| Measure | A | B | C | D | E |", "|---|---:|---:|---:|---:|---:|"])
    for k, label in metrics:
        lines.append(
            "| " + label + " | " + " | ".join(display((r | sizes[r["arm"]])[k], label) for r in group_rows) + " |"
        )
    lines.extend(
        [
            "",
            "Differences run from left to right. Brackets show pointwise 95% intervals. Rates are in percentage points.",
            "",
            "| Pair | Success | Tokens | Structure | Type | Retry | Gains | Losses | Unique flips |",
            "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
        ]
    )
    for r in paired:
        if r["group"] != group:
            continue

        def interval(k):
            v, low, h = [float(r[k + i]) * (1 if k == "total" else 100) for i in ("", "_lo", "_hi")]
            return f"{v:+.2f} [{low:.2f}, {h:.2f}]"

        lines.append(
            "| "
            + " | ".join(
                [r["pair"]]
                + [interval(k) for k in ("success", "total", "structure", "type_error", "retry")]
                + [r[k] for k in ("gain", "loss", "unique")]
            )
            + " |"
        )
    lines.append("")
Path("results/tables.md").write_text("\n".join(lines))
