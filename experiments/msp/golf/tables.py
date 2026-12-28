"""Compile the hand-written lexicon into length-prefixed UTF-8 patterns."""

import ast
import re
import sys
from pathlib import Path

raw = Path("src/lexicon.rs").read_text()


def words(name):
    source = re.search("const " + name + r": .*?= &(\[.*?\]);", raw, re.S)[1]
    return ast.literal_eval(source)


def table(file, groups):
    data = bytearray()
    patterns = {}
    for token, items in groups.items():
        for word in items:
            patterns.setdefault(word.encode(), token)
    buckets = [bytearray() for _ in range(16)]
    for word in sorted(patterns, key=lambda w: (-len(w), w)):
        kind = patterns[word]
        entry = bytes([len(word) + 1, ord(kind) if isinstance(kind, str) else kind]) + word
        data.extend(entry)
        buckets[word[0] & 15].extend(entry)
    if file == "units":
        offsets = bytearray()
        body = bytearray()
        for chunk in buckets + [b""]:
            offsets.extend((34 + len(body)).to_bytes(2, "little"))
            body.extend(chunk)
        Path("dist/index.bin").write_bytes(offsets + body)
    print(file, len(patterns), len(data))
    Path("dist/" + file + ".bin").write_bytes(data)


tiny = "--tiny" in sys.argv
units = {
    "j": "匹羽個本名人枚泊台冊杯席件組つ",
    "c": "只个张头把位瓶间",
    "v": ["টি", "জন", "con", "quả", "chiếc"],
    "k": ["개", "마리", "장", "ตัว", "ใบ", "คัน"],
    "u": "kg g m km cm mm mL L % ℃ €".split(),
}
if not tiny:
    units["u"] += (
        [u for u in words("UNITS") if u != "年間"]
        + words("MEASURES")
        + "seconds minute hour day week year month months years percent ml ms km/h m² m³ metres meters miles feet 次 公尺 元 岁 歳".split()
    )
    units["x"] = words("COUNT")
table("units", units)
table(
    "bounds",
    {3: words("LOWER"), 4: words("UPPER"), 5: ["以上", "이상", "على الأقل"], 6: ["以下", "이하", "على الأكثر"]},
)
