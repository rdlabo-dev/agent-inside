# Inputs and outputs · Python

A guest sends a dish photo and a PDF menu. Your app wants to display the matching dish name or “No match”. Pass both files and the expected reply shape to the same `agent.run` call. Your app supplies `agent`, the guest’s scoped `storage`, the photo and the menu. Choose a model that supports both formats. Hosted calls may incur charges. The model client stays open for the entire call.

```python
from pydantic import BaseModel, ConfigDict

class MenuMatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    dish_name: str | None

dish = await agent.run("Which dish on the menu is in this photo? Return null for the name if there is no match.", files=[
    {"media_type": "image/jpeg", "data": photo_bytes},
    {"media_type": "application/pdf", "data": menu_pdf, "filename": "menu.pdf"},
], output=MenuMatch, storage=storage)
if dish.status == "completed" and isinstance(dish.output, MenuMatch):
    print(dish.output.dish_name or "No match")
```

<a id="send-an-image"></a>
<a id="send-multiple-files"></a>

<a id="files"></a>

## Attach a photo and a menu with `files`

Supply an ordered list of [attachment dictionaries](#attachment-fields). Here `photo_bytes` contains a JPEG and `menu_pdf` contains PDF bytes. Custom providers receive the same fields. Chat Completions uses filenames for PDFs. Google receives them as display names.

### Check file support before sending

Enforce file counts, sizes and allowed content in your app before calling the SDK. Check that the model and reviewer both support every format. The Chat Completions adapter sends images, WAV, MP3 and PDF. The Google adapter sends inline bytes. Provider limits still apply.

### What the conversation retains

Generation and review receive the files on every inference in this turn. The thread stores dialogue and can contain details inferred from the files. It never stores the attachments themselves. Supply them again if needed. The JSON chat endpoint accepts text only.

<a id="request-a-typed-reply"></a>

<a id="output"></a>

## Request a typed reply with `output`

`output` describes the final reply your app receives. `MenuMatch` requires the `dish_name` field and rejects extra fields. A missing match is represented by `None`. For example, a match for Margherita pizza prints `Margherita`. A tool’s output schema separately checks the data its handler returns.

You can use either option on its own. Omit `output` for a text reply or omit `files` when the question needs no attachments.

### Handle an invalid or pending reply

Check for [pending approval](agent.md#result) before using the answer. Invalid answers get one answer-only retry within the remaining budget and are never saved. A valid shape cannot establish factual accuracy. Receipts come directly from the service without another generation.

## Attachment fields

Each [`Attachment`](../reference/python.md#attachment) dictionary accepts these fields.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `media_type` | string | Yes | — | MIME type. |
| `data` | bytes | Yes | — | File contents. |
| `filename` | string | No | None | Nonblank when present. |
