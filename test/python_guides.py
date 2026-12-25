"""Exercise the generated Python examples with an installed SDK and an offline model."""

import ast
import logging
import re
from pathlib import Path
from textwrap import indent
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

examples = {}
for page in Path("docs/python").glob("*.md"):
    for key, code in re.findall(r"^```python id=([\w-]+)\n(.*?)^```$", page.read_text(), re.M | re.S):
        compile(code, key, "exec", flags=ast.PyCF_ALLOW_TOP_LEVEL_AWAIT)
        examples[key] = code


def generate(question, *, history, **kwargs):
    if not history or "result" not in history[-1]:
        guests = 4
        if question == "What about six?":
            assert history[-1]["user"] == "Can you seat four tonight?"
            assert history[-1]["assistant"] == "19:00, 20:00"
            guests = 6
        return {"calls": [{"name": "tables", "args": {"guests": guests}}]}, 320
    return {"text": ", ".join(history[-1]["result"])}, 270


def review(*args, **kwargs):
    return "accept", 200


model = SimpleNamespace(generate=generate, review=review)
events = []


class Capture(logging.Handler):
    def emit(self, record):
        events.append(record.agent_inside)


logging.getLogger("agent").addHandler(Capture())
# Replace the single run inside the quick start's open client, exactly as the storage guide describes.
before, call, after = examples["quickstart-chat"].partition("        reply = await agent.run(")
assert call
tail = after[after.index('if __name__ == "__main__":') :]
body = examples["storage-conversation"] + examples["agent-restore"] + examples["agent-logger"]
source = examples["quickstart-define-tables"] + examples["storage-memory"] + before + indent(body, "        ") + tail
with (
    patch("openai.AsyncOpenAI", return_value=AsyncMock()),
    patch("agent_inside.providers.create_openai", return_value=lambda _: model),
    patch("builtins.print") as output,
):
    exec(source, {"__name__": "__main__"})

output.assert_any_call("User", "Can you seat four tonight?")
output.assert_any_call("User", "What about six?")
output.assert_any_call("Agent", "20:00")
assert any(e["event"] == "generate" and e["tokens"] == 320 for e in events), events
assert any(e["event"] == "turn" and e["totalTokens"] == 790 for e in events), events
