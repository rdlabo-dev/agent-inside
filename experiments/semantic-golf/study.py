"""Offline post-read inputs. Optional scoring of a separate human-reviewed run."""

import json, sys
from pathlib import Path
from score import infer

cases = [
    (
        "length",
        120,
        "Total length of the product in centimeters",
        "total product length (cm)",
    ),
    ("length", 120, "Length of the cable in meters", "cable length (m)"),
    ("weight", 120, "Weight of the parcel in kilograms", "parcel weight (kg)"),
    ("price", 120, "Price per person including tax", "price/person incl tax"),
    ("price", 120, "Price per person excluding tax", "price/person excl tax"),
    ("price", 120, "Price in USD", "price (USD)"),
    ("price", 120, "Price in JPY", "price (JPY)"),
    ("length", 120, "梱包後の長さ（cm）", "梱包後の長さ cm"),
]


def shorten(key, text, edges, diff):
    raw = text.encode()
    for kind, a, b, c, d in edges:
        if (
            kind != "unit"
            or d >= a
            or b != len(raw)
            or raw[c:d].decode().lower() != key
        ):
            continue
        # Restrict edits to an explicit grammar. Preserve any unknown qualifier.
        before = raw[:c].decode()
        link = raw[d:a].decode()
        if before not in ("", "Total ") or not (
            link == " in " or (link.startswith(" of the ") and link.endswith(" in "))
        ):
            return text
        unit = raw[a:b].decode()
        symbol = {"centimeters": "cm", "meters": "m", "kilograms": "kg"}.get(unit, unit)
        subject = link[8:-4] if link != " in " else ""
        if subject and not subject.isalpha():
            return text
        return " ".join(
            x for x in [before.strip(), subject, "" if diff else key, symbol] if x
        )
    return text


def prompts():
    for i, (key, value, text, phrase) in enumerate(cases):
        edges = next(infer(15, [text]))
        for variant, hint in zip(
            ["original", "phrase", "semantic", "diff", "none"],
            [
                text,
                phrase,
                shorten(key, text, edges, False),
                shorten(key, text, edges, True),
                "",
            ],
        ):
            yield dict(
                case=i,
                variant=variant,
                question="Explain the returned measurement or price, its subject, units and any qualifiers. Mark unknowns.",
                result={key: value},
                hint=hint,
            )


rows = list(prompts())
if len(sys.argv) == 1:
    for row in rows:
        print(json.dumps(row, ensure_ascii=False))
else:
    actual = [json.loads(s) for s in Path(sys.argv[1]).read_text().splitlines()]
    assert sorted((r["case"], r["variant"]) for r in actual) == sorted(
        (r["case"], r["variant"]) for r in rows
    )
    for variant in sorted({row["variant"] for row in rows}):
        group = [r for r in actual if r["variant"] == variant]
        correct, inp, out, ms = [
            sum(r[k] for r in group)
            for k in ("correct", "input_tokens", "output_tokens", "elapsed_ms")
        ]
        print(variant, correct / len(group), inp, out, inp + out, ms / len(group))
