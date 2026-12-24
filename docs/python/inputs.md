# Inputs and outputs · Python

Use `files` to give the model a photo or document. Use `output` when your app needs a typed answer. Both options apply to one `agent.run` call. Hosted models may incur charges. In the [chat example](agent.md), replace the first `agent.run` call and its print block inside `async with AsyncOpenAI() as client:`. Keep the client open while awaiting each call.

<a id="send-an-image"></a>
<a id="send-multiple-files"></a>

<a id="files"></a>

## Attach a photo and a menu with `files`

Supply an ordered list of [attachment dictionaries](#attachment-fields). Here `photo_bytes` contains a JPEG and `menu_pdf` contains PDF bytes. Custom providers receive the same fields. Chat Completions uses filenames for PDFs. Google receives them as display names.

```python
dish = await agent.run("Which dish on the menu is in this photo?", files=[
    {"media_type": "image/jpeg", "data": photo_bytes},
    {"media_type": "application/pdf", "data": menu_pdf, "filename": "menu.pdf"},
])
if dish.status == "completed":
    print(dish.output)
```

### Check file support before sending

Enforce file counts, sizes and allowed content in your app before calling the SDK. Check that the model and reviewer both support every format. The Chat Completions adapter sends images, WAV, MP3 and PDF. The Google adapter sends inline bytes. Provider limits still apply.

### What the conversation retains

Generation and review receive the files on every inference in this turn. The thread stores dialogue and can contain details inferred from the files. It never stores the attachments themselves. Supply them again if needed. The JSON chat endpoint accepts text only.

<a id="request-a-typed-reply"></a>

<a id="output"></a>

## Request a typed reply with `output`

Use `output` to shape the final answer. A tool's output schema applies to the data returned by the service. For broad model support, require every field and forbid extras.

```python
from pydantic import BaseModel, ConfigDict

class Seats(BaseModel):
    model_config = ConfigDict(extra="forbid")
    count: int

answer = await agent.run("Count the seats at two tables of four.", output=Seats)
if answer.status == "completed" and isinstance(answer.output, Seats):
    print(answer.output.count)
```

The example should print `8`. You can also combine `files` and `output` in one call.

### Handle an invalid or pending reply

Check for [pending approval](agent.md#result) before using the answer. Invalid answers get one answer-only retry within the remaining budget and are never saved. A valid shape cannot establish factual accuracy. Receipts come directly from the service without another generation.

## Attachment fields

Each [`Attachment`](../reference/python.md#attachment) dictionary accepts these fields.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `media_type` | string | Yes | — | MIME type. |
| `data` | bytes | Yes | — | File contents. |
| `filename` | string | No | None | Nonblank when present. |
