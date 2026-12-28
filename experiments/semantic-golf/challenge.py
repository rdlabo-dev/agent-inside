"""Diagnostic cases, visible to developers. Offsets computed from unique fragments."""

import json, sys
from score import suite

examples = [
    (
        "17匹のかえると3羽の鳥",
        "unit 匹 17",
        "quantity 17 かえる",
        "unit 羽 3",
        "quantity 3 鳥",
    ),
    ("3只青蛙", "unit 只 3", "quantity 3 青蛙"),
    ("17 frogs", "quantity 17 frogs"),
    ("🐸 ١٧ kg", "unit kg ١٧"),
    ("長さ：１２０cm", "value １２０ 長さ", "unit cm １２０"),
    ("≥ १२ kg", "unit kg १२", "min ≥ १२"),
    ("5000円以下の赤ワイン", "unit 円 5000", "max 以下 5000", "price 5000 赤ワイン"),
    ("Price per person including tax", "per person Price", "includes tax Price"),
    (
        "Total length of product in centimeters",
        "unit centimeters length",
        "of product length",
        "modifier Total length",
    ),
    ("Order #17",),
    ("ab-17",),
    ("17",),
    ("🧑‍🍳",),
    ("12 kgg",),
    ("17 blorps", "quantity 17 blorps"),
    ("12 to 20 kg", "range 12 20", "unit kg 20"),
    ("予約をキャンセルしないで", "negation ない キャンセル", "target 予約 キャンセル"),
    ("Do not cancel", "negation not cancel"),
    ("If available, book", "condition available book"),
    ("明日 4人で予約できますか？", "unit 人 4", "time 明日 予約", "quantity 4 予約"),
    ("Is there a table for 4 guests?", "quantity 4 guests"),
    ("Please reserve 2 seats at 19:30", "quantity 2 seats", "time 19:30 reserve"),
    ("17匹のfrogs", "unit 匹 17", "quantity 17 frogs"),
    ("Weight: ٤٢ kg", "value ٤٢ Weight", "unit kg ٤٢"),
    ("Cancel the second reservation, not the first.", "negation not first"),
]


def span(s, x):
    assert s.count(x) == 1
    i = s.encode().index(x.encode())
    return i, i + len(x.encode())


def case(s, *labels):
    return s, {(k, *span(s, a), *span(s, b)) for k, a, b in map(str.split, labels)}


print(
    json.dumps(
        suite(
            {"diagnostic": [case(*row) for row in examples]},
            list(map(int, sys.argv[1:])) or [1, 14, 15, 16],
            False,
        ),
        indent=1,
    )
)
