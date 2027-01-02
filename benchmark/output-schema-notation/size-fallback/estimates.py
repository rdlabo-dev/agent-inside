import gzip
import json

from summarize import enc, write

cache = {}
with open("../../../dist/preflight.jsonl") as f:
    for line in f:
        digest, o = json.loads(line)
        if digest not in cache:
            cache[digest] = len(enc.encode(json.dumps(o, ensure_ascii=False, separators=(",", ":"))))

rows = []
for file in ("offline", "catalog"):
    for r in json.load(gzip.open("results/raw/" + file + ".json.gz")):
        for j, t in enumerate(r["log"]):
            rows.append(
                dict(
                    panel=file,
                    case=r.get("name") or str(r["group"]) + "-" + str(r["i"]),
                    arm=r["arm"],
                    check=j,
                    mode=t["kind"],
                    bytes=t["bytes"],
                    estimated_o200k=cache[t["hash"]],
                )
            )
write("estimates", rows)
