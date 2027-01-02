import csv
import gzip
import hashlib
import json
import subprocess
import tarfile
import zipfile
from pathlib import Path

rows = json.loads(Path("results/raw/bundle.json").read_text())
for arm, row in rows.items():
    d = Path("../../../dist") / arm
    npm = next(d.glob("*.tgz"))
    wheel = next(d.glob("*.whl"))
    row["npm"] = npm.stat().st_size
    row["npm_unpacked"] = sum(m.size for m in tarfile.open(npm))
    row["wheel"] = wheel.stat().st_size
    archive = zipfile.ZipFile(wheel)
    row["wheel_unpacked"] = sum(m.file_size for m in archive.infolist())
    row["py"] = sum(m.file_size for m in archive.infolist() if m.filename.endswith(".py"))
    for label, f in [
        ("wasm", d / "dist/turn_bg.wasm"),
        ("native", next((d / "agent_inside").glob("*.so"))),
        ("binding", d / "dist/turn.d.ts"),
    ]:
        b = f.read_bytes()
        assert b == (Path("../../../dist/A") / f.relative_to(d)).read_bytes()
        row[label] = len(b)
        row[label + "_gzip"] = len(gzip.compress(b, mtime=0))
        if arm == "A":
            print(label, hashlib.sha256(b).hexdigest())
with open("results/package-size.csv", "w") as f:
    w = csv.writer(f, lineterminator="\n")
    w.writerow(["metric", "A", "D1", "delta", "repeat_A"])
    for k in rows["A"]:
        a, d, b = [rows[r][k] for r in ["A", "D", "A2"]]
        w.writerow([k, a, d, d - a, b])
with open("results/implementation-cost.csv", "w") as f:
    w = csv.writer(f, lineterminator="\n")
    w.writerow("language,files,base,added,deleted,net,D1".split(","))
    for lang in ["typescript", "python", "rust"]:
        lines = (
            []
            if lang == "rust"
            else subprocess.check_output(
                ["git", "apply", "--numstat", str(Path("prototypes/" + lang + ".patch").resolve())], cwd="../../.."
            )
            .decode()
            .splitlines()
        )
        counts = [s.split() for s in lines]
        base = sum(len((Path("../../..") / file).read_bytes().splitlines()) for _, _, file in counts)
        a = sum(int(x) for x, _, _ in counts)
        b = sum(int(x) for _, x, _ in counts)
        w.writerow([lang, len(counts), base, a, b, a - b, base + a - b])
