"""Select the instrumented benchmark child in tau workers only."""

import os

if os.getenv("NOTATION_ARM"):
    import subprocess
    import types
    from pathlib import Path

    import bridge

    bridge.register()

    def spawn(cmd, **opts):
        assert cmd == ["node", "benchmark/agent.mjs"]
        return subprocess.Popen(["node", str(Path(os.environ["PILOT_DIR"]) / "agent.mjs")], **opts)

    bridge.subprocess = types.SimpleNamespace(Popen=spawn, PIPE=subprocess.PIPE)
