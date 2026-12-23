# Inputs and outputs · Python

Pass `files` or `output` to `agent.run` for one turn. In the [chat example](agent.md), replace the first `agent.run` call and its print block inside `async with AsyncOpenAI() as client:`. Keep the client open while awaiting each call.

<a id="send-an-image"></a>
<a id="send-multiple-files"></a>

## files

Supply an ordered list of [Attachment](../reference/python.md#attachment) dictionaries. Custom providers receive the same fields. Chat Completions uses filenames for PDFs. Google receives them as display names.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `media_type` | string | Yes | — | MIME type. |
| `data` | bytes | Yes | — | File contents. |
| `filename` | string | No | None | Nonblank when present. |

```python
await agent.run("Which dish on the menu is in this photo?", files=[
    {"media_type": "image/jpeg", "data": photo_bytes},
    {"media_type": "application/pdf", "data": menu_pdf, "filename": "menu.pdf"},
])
```

Enforce file counts, sizes and allowed content in your app before calling the SDK. Check that the model and reviewer both support every format. The Chat Completions adapter sends images, WAV, MP3 and PDF. The Google adapter sends inline bytes. Provider limits still apply.

Generation and review receive the files on every inference in this turn. The thread stores dialogue and can contain details inferred from the files. It never stores the attachments themselves. Supply them again if needed. The JSON chat endpoint accepts text only.

<a id="request-a-typed-reply"></a>

## output

Use `output` to shape the final answer. A tool's output schema applies to the data returned by the service. For broad model support, require every field and forbid extras.

```python
from pydantic import BaseModel, ConfigDict

class Seats(BaseModel):
    model_config = ConfigDict(extra="forbid")
    count: int

answer = await agent.run("Count the seats at two tables of four.", output=Seats)
if isinstance(answer.output, Seats):
    print(answer.output.count)
```

You can combine `files` and `output`. Check for pending approval before using the answer. Invalid answers get one answer-only retry within the remaining budget and are never saved. A valid shape cannot establish factual accuracy. Receipts come directly from the service without another generation.
