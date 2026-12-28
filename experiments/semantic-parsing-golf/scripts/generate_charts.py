#!/usr/bin/env python3
"""Render self-contained benchmark charts and the measured dev iteration log."""

import json
import math
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RESULTS = ROOT / "benchmarks" / "results.json"
CHARTS = ROOT / "docs" / "charts"
VARIANTS = ("A", "B", "C", "D", "E", "F")
CLASSES = ("Golf", "Tiny", "Micro", "Small", "Maximum")
COLORS = ("#0353a4", "#108467", "#96358a", "#be521f")
QUALITY = ("precision", "recall", "f1")
ITERATIONS = [
    ("A", None, "Number and symbol baseline"),
    ("B", "A", "Unicode script-transition scan and Han numerals"),
    ("C", "B", "Finite-state local classifier and binding cascade"),
    ("D", "C", "Anchor-first quantity islands and local schemas"),
    ("E", "D", "Multilingual cue tables and ordered slot templates"),
    ("F", "E", "Guarded selective composition; streaming lexing and direct entity fast path"),
    ("NoIdentifiers", "F", "Identifier-guard removal (rejected)"),
    ("NoStructural", "F", "Script-independent scanner ablation (rejected)"),
    ("Proximity", "F", "Fallback to closest alphabetic token (rejected)"),
    ("Golf", "A", "Standalone source-minimized quantity matcher"),
    ("Tiny", "Golf", "Unicode, constraint and schema tier"),
    ("Micro", "Tiny", "Multilingual, condition and range tier"),
    ("Small", "Micro", "Full SAIC, including length descriptions"),
    ("Maximum", "Small", "Extended unit and connector lexicons"),
]

UD_ITERATIONS = """
## UD prose iterations

The [projection diagnostic](ud_evaluation.md#why-the-original-recall-was-zero)
found no projected predictions before exact matching. The frozen UD dev set
has 7,357 gold edges; the synthetic dev set has 44. UD metrics below are
micro averages. Only UD train/dev and synthetic dev were used to select rules.

| Trial | Change | UD train P / R / F1 | UD dev P / R / F1 | Synthetic dev P / R | Synthetic dev P95 @256 |
| --- | --- | --- | --- | --- | ---: |
| Baseline | Original closed patterns; no projected predictions | — | 0.00 / 0.00 / 0.00 | 100.00 / 90.91 | — |
| 1 | Adjacent known count nouns and negated predicates; rejected | — | 88.67 / 2.45 / 4.76 | 100.00 / 90.91 | 119.66 µs |
| 2 | Reject auxiliary candidates, ranges, grouped digits and ambiguous unit compounds | 98.76 / 4.88 / 9.30 | 99.39 / 2.22 / 4.33 | 100.00 / 90.91 | 254.41 µs |
| 3 | Add spelled range endpoints and restrictive/approximate cue guards | 99.20 / 4.76 / 9.09 | 100.00 / 2.16 / 4.23 | 100.00 / 90.91 | 132.04 µs |
| 4 | Expand count nouns, including Cyrillic, Devanagari and Southeast Asian forms | 99.20 / 4.80 / 9.17 | 99.14 / 3.14 / 6.09 | 100.00 / 90.91 | 147.31 µs |
| 5 | Block adjacent month and magnitude cues; freeze | 99.20 / 4.80 / 9.17 | 100.00 / 3.14 / 6.09 | 100.00 / 90.91 | 115.02 µs |

The frozen parser recovered 231 dev edges without false positives. On a
single held-out evaluation, UD test was **96.60% / 2.48% / 4.83%** (227/235
predictions correct), below the 99% precision target. Synthetic eval was
**100.00% / 77.42% / 87.27%**. No test feedback was used to tune rules.
"""


class Svg:
    def __init__(self, title, subtitle):
        self.parts = [
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 550" role="img">',
            f"<title>{escape(title)}</title><desc>{escape(subtitle)}</desc>",
            "<style>text{font:14px system-ui,sans-serif;fill:#18283d}.title{font-size:27px;font-weight:700}"
            ".sub{fill:#475973}.axis{fill:#475973;font-size:13px}.grid{stroke:#d8e0eb}.bold{font-weight:700}</style>",
            '<rect width="1000" height="550" fill="#fbfdff"/>',
        ]
        self.text(36, 46, title, "title")
        self.text(36, 74, subtitle, "sub")

    def text(self, x, y, value, klass="", anchor="start"):
        self.parts.append(
            f'<text x="{x:.2f}" y="{y:.2f}" class="{klass}" text-anchor="{anchor}">{escape(str(value))}</text>'
        )

    def line(self, x1, y1, x2, y2, style='class="grid"'):
        self.parts.append(f'<line x1="{x1:.2f}" y1="{y1:.2f}" x2="{x2:.2f}" y2="{y2:.2f}" {style}/>')

    def rect(self, x, y, w, h, color, tooltip=""):
        self.parts.append(
            f'<rect x="{x:.2f}" y="{y:.2f}" width="{w:.2f}" height="{h:.2f}" rx="2" fill="{color}">'
            f"<title>{escape(tooltip)}</title></rect>"
        )

    def dot(self, x, y, color, tooltip):
        self.parts.append(
            f'<circle cx="{x:.2f}" cy="{y:.2f}" r="6" fill="{color}" stroke="#fff" stroke-width="1.2">'
            f"<title>{escape(tooltip)}</title></circle>"
        )

    def legend(self, entries, x=80, y=495):
        for label, color in entries:
            self.rect(x, y - 12, 12, 12, color)
            self.text(x + 18, y, label)
            x += 130

    def save(self, name):
        (CHARTS / name).write_text("\n".join([*self.parts, "</svg>"]) + "\n", encoding="utf-8")


def pareto(names, candidates, sizes, min_precision=0.0, split="dev", include_latency=False):
    points = {
        name: (
            sizes[name]["source_gzip"],
            -candidates[name][split]["micro"]["relations"]["f1"],
            candidates[name][split]["latency_256"]["p95_us"] if include_latency else 0,
        )
        for name in names
        if candidates[name][split]["micro"]["relations"]["precision"] >= min_precision
    }
    return sorted(
        (
            name
            for name, point in points.items()
            if not any(other != point and all(a <= b for a, b in zip(other, point)) for other in points.values())
        ),
        key=lambda n: (points[n][0], -points[n][1], points[n][2]),
    )


def accuracy(candidates, sizes):
    svg = Svg(
        "Parser source size vs relation quality",
        "Held-out evaluation · annotated byte spans and relation labels · gzip -9 -n",
    )
    left, right, top, bottom = 85, 718, 114, 415
    low, high = [math.log10(n) for n in (700, 13000)]

    def ypos(n):
        return bottom - n * (bottom - top)

    def xpos(n):
        return left + (math.log10(n) - low) / (high - low) * (right - left)

    for p in (0, 25, 50, 75, 100):
        y = ypos(p / 100)
        svg.line(left, y, right, y)
        svg.text(left - 9, y + 4, f"{p}%", "axis", "end")
    for n in (1000, 2000, 5000, 10000):
        x = xpos(n)
        svg.line(x, top, x, bottom)
        svg.text(x, bottom + 24, f"{n:,}", "axis", "middle")
    svg.text((left + right) / 2, 470, "Compressed source bytes (log scale)", "axis", "middle")
    frontier = pareto(CLASSES, candidates, sizes, split="eval")
    for previous, current in zip(frontier, frontier[1:]):
        points = [
            (xpos(sizes[n]["source_gzip"]), ypos(candidates[n]["eval"]["micro"]["relations"]["f1"]))
            for n in (previous, current)
        ]
        svg.line(*points[0], *points[1], 'stroke="#96358a" stroke-dasharray="4 5"')
    for i, name in enumerate(CLASSES):
        rs = candidates[name]["eval"]["micro"]["relations"]
        size = sizes[name]["source_gzip"]
        for color, metric in zip(COLORS, QUALITY):
            svg.dot(xpos(size), ypos(rs[metric]), color, f"{name} · {metric}: {rs[metric]:.1%} · {size:,} bytes")
        svg.text(755, 140 + i * 46, f"{name}  {size:,} B", "bold")
        svg.text(755, 160 + i * 46, " / ".join(f"{rs[k]:.1%}" for k in QUALITY), "axis")
    svg.legend(list(zip(("Precision", "Recall", "F1", "F1 frontier"), [*COLORS[:3], "#96358a"])), y=521)
    svg.save("pareto_size_accuracy.svg")


def variants(candidates):
    svg = Svg(
        "Variants A–F: relation quality", "Held-out evaluation · coverage = percentage of gold relations recovered"
    )
    top, bottom = 110, 420
    for pct in (0, 25, 50, 75, 100):
        y = bottom - pct / 100 * (bottom - top)
        svg.line(76, y, 955, y)
        svg.text(66, y + 4, f"{pct}%", "axis", "end")
    for i, name in enumerate(VARIANTS):
        m = candidates[name]["eval"]["micro"]
        rs = {**m["relations"], "coverage": m["coverage"]}
        for j, (key, color) in enumerate(zip((*QUALITY, "coverage"), COLORS)):
            h = rs[key] * (bottom - top)
            svg.rect(104 + i * 143 + j * 27, bottom - h, 22, h, color, f"{name} · {key}: {rs[key]:.1%}")
        svg.text(155 + i * 143, 451, name, "bold", "middle")
    svg.legend(list(zip(("Precision", "Recall", "F1", "Coverage"), COLORS)), y=513)
    svg.save("variants_comparison.svg")


def latency(candidates):
    names = (*VARIANTS, *CLASSES)
    svg = Svg(
        "Latency and throughput at 256 characters",
        "Held-out inputs cycled to exactly 256 Unicode scalar values · timings are machine-specific",
    )
    top, bottom = 115, 405
    rows = {n: candidates[n]["eval"]["latency_256"] for n in names}
    maximum = max(125, math.ceil(max(row["p99_us"] for row in rows.values()) / 25) * 25)

    def y_at(value):
        return bottom - value / maximum * (bottom - top)

    for y in range(0, int(maximum) + 1, max(25, math.ceil(maximum / 150) * 25)):
        at = y_at(y)
        svg.line(69, at, 933, at)
        svg.text(59, at + 4, f"{y}µs", "axis", "end")
    svg.line(69, y_at(100), 933, y_at(100), 'stroke="#a62127" stroke-width="2" stroke-dasharray="6 4"')
    svg.text(935, y_at(100) - 7, "100µs target", "axis", "end")
    for i, name in enumerate(names):
        x = 108 + i * 78
        row = rows[name]
        for j, (key, color) in enumerate(zip(("p50_us", "p95_us", "p99_us"), COLORS)):
            y = y_at(row[key])
            svg.rect(x - 23 + 16 * j, y, 13, bottom - y, color, f"{name} · {key}: {row[key]:.2f}µs")
        svg.text(x, 429, name, "bold", "middle")
        svg.text(x, 452, f"{row['docs_per_second'] / 1000:.1f}k", "axis", "middle")
        svg.text(x, 470, f"{row['mb_per_second']:.1f}", "axis", "middle")
    svg.text(12, 452, "docs/s", "axis")
    svg.text(12, 470, "MB/s", "axis")
    svg.legend(list(zip(("P50", "P95", "P99", "100µs target"), [*COLORS[:3], "#a62127"])), y=523)
    svg.save("latency_throughput.svg")


def iteration_log(dev_candidates, report, sizes):
    lines = [
        "# Measured optimization loop",
        "",
        "All iteration metrics below come from the **dev-only** run. Experiments never read eval. "
        "Iterations are runnable parser configurations measured against the same frozen dev inputs, not an inferred commit history. "
        "Reference deltas compare each iteration with the named implementation.",
        "",
        "| # | Algorithm | Reference | Source B | Source gzip B | Wasm B | Relation P / R / F1 | Coverage | 256-char P95 µs | HWM KB | gzip B / correct relation | Improvement | Regression |",
        "|---:|---|---|---:|---:|---:|---|---:|---:|---:|---:|---|---|",
    ]
    entries = []
    for i, (name, base, note) in enumerate(ITERATIONS, 1):
        row = dev_candidates[name]
        run = row["dev"]
        m = run["micro"]
        rs = m["relations"]
        size = sizes[name]
        per_hit = size["source_gzip"] / m["relation_tp"] if m["relation_tp"] else None
        latency_value = run["latency_256"]["p95_us"]
        delta = {}
        if base:
            b = dev_candidates[base]["dev"]
            delta = {
                "P pp": (rs["precision"] - b["micro"]["relations"]["precision"]) * 100,
                "R pp": (rs["recall"] - b["micro"]["relations"]["recall"]) * 100,
                "gzip B": size["source_gzip"] - sizes[base]["source_gzip"],
                "P95 µs": latency_value - b["latency_256"]["p95_us"],
            }
        better = []
        worse = []
        for metric, diff in delta.items():
            if abs(diff) >= 0.05:
                dest = better if (diff > 0) == (metric.endswith("pp")) else worse
                dest.append(f"{metric} {diff:+.1f}")
        improvement = ", ".join(better) or "—"
        regression = ", ".join(worse) or "—"
        p, r, f1 = (rs[k] for k in QUALITY)
        bpr = "—" if per_hit is None else f"{per_hit:.1f}"
        lines.append(
            f"| {i} | {name}: {note} | {base or '—'} | {size['source_raw']:,} | {size['source_gzip']:,} | "
            f"{size['wasm_raw']:,} | {p:.1%} / {r:.1%} / {f1:.1%} | {m['coverage']:.1%} | "
            f"{latency_value:.2f} | {run['peak_kb']:,} | {bpr} | {improvement} | {regression} |"
        )
        entries.append(
            {
                "step": i,
                "candidate": name,
                "algorithm": note,
                "reference": base,
                "source_raw": size["source_raw"],
                "source_gzip": size["source_gzip"],
                "wasm_raw": size["wasm_raw"],
                "relation": rs,
                "coverage": m["coverage"],
                "latency_256": run["latency_256"],
                "peak_kb": run["peak_kb"],
                "gzip_bytes_per_correct_relation": per_hit,
                "deltas": delta,
                "improvement": improvement,
                "regression": regression,
            }
        )
    names = [name for name, _, _ in ITERATIONS]
    unconstrained = pareto(names, dev_candidates, sizes)
    qualified = pareto(names, dev_candidates, sizes, min_precision=0.99)
    with_latency = pareto(names, dev_candidates, sizes, include_latency=True)
    qualified_with_latency = pareto(names, dev_candidates, sizes, min_precision=0.99, include_latency=True)
    lines.extend(
        [
            "",
            f"**Dev Pareto frontier (minimize gzip source, maximize relation F1):** {', '.join(unconstrained)}.",
            f"**Same frontier with at least 99% relation precision:** {', '.join(qualified) or 'none'}.",
            f"**Three-axis dev frontier (also minimize 256-character P95):** {', '.join(with_latency)}.",
            f"**Three-axis frontier with at least 99% relation precision:** {', '.join(qualified_with_latency) or 'none'}.",
            "Exact ties remain on the frontier. The unconstrained algorithm with highest F1 is not necessarily the safest.",
            "",
            "The proximity and identifier ablations quantify the safety/recall trade-off. The early bound checks, "
            "streaming scanner and direct entity path avoid syntax-independent work; the dev benchmark was rerun after those changes.",
        ]
    )
    (ROOT / "docs" / "optimization.md").write_text("\n".join(lines) + "\n" + UD_ITERATIONS, encoding="utf-8")
    report["optimization_iterations"] = entries
    report["dev_pareto"] = {
        "all": unconstrained,
        "precision_at_least_99_percent": qualified,
        "including_latency": {
            "all": with_latency,
            "precision_at_least_99_percent": qualified_with_latency,
        },
    }


def main():
    report = json.loads(RESULTS.read_text(encoding="utf-8"))
    candidates = {row["name"]: row for row in report["candidates"]}
    sizes = report["sizes"]["by_candidate"]
    CHARTS.mkdir(parents=True, exist_ok=True)
    accuracy(candidates, sizes)
    variants(candidates)
    latency(candidates)
    iteration_log(candidates, report, sizes)
    RESULTS.write_text(json.dumps(report, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Generated {len(list(CHARTS.glob('*.svg')))} comparison SVGs and docs/optimization.md")


if __name__ == "__main__":
    main()
