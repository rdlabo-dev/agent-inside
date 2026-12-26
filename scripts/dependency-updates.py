"""Probe same-major upgrades in the temporary installed-package consumer."""

import json
import sys
import tomllib
from pathlib import Path

root = Path(__file__).resolve().parents[1]
consumer = Path(sys.argv[1])


def npm_pin(package, name):
    manifest = root / "sdk/typescript" / package / "package.json"
    return "^" + json.loads(manifest.read_text())["dependencies"][name]


overrides = {
    "@ai-sdk/provider": npm_pin("core", "@ai-sdk/provider"),
    "@modelcontextprotocol/server": npm_pin("mcp", "@modelcontextprotocol/server"),
}
manifest = consumer / "package.json"
manifest.write_text(json.dumps({**json.loads(manifest.read_text()), "overrides": overrides}))
dev = json.loads((root / "package.json").read_text())["devDependencies"]
for name in dev:
    if name in ("ai", "@modelcontextprotocol/client") or name.startswith("@ai-sdk/"):
        dev[name] = "^" + dev[name]
(consumer / "updates.json").write_text(json.dumps({"devDependencies": dev}))

project = tomllib.loads((root / "sdk/python/pyproject.toml").read_text())["project"]
with (consumer / "updates.txt").open("w") as requirements:
    for name, dependencies in [
        ("pydantic", project["dependencies"]),
        ("mcp", project["optional-dependencies"]["mcp"]),
    ]:
        pin = next(dep for dep in dependencies if dep.startswith(name + "==")).split("==")[1]
        print(f"{name}>={pin},<{int(pin.split('.')[0]) + 1}", file=requirements)
