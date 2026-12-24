# Inputs and outputs · Python

A guest sends a photo and a PDF menu. Ask for the name of the dish and display it in your app.

Use the agent and storage from [Quick Start](README.md#2-use-the-tool-in-chat) with a model that supports both files. Pass the JPEG and PDF bytes as `photo_bytes` and `menu_pdf` inside the open client block.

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

## Attach files

For a photo alone, remove the PDF from `files` and ask “What dish is this?”

### Check file support before sending

Enforce file counts, sizes and allowed content in your app before calling the SDK. Check that the model and reviewer both support every format. The Chat Completions adapter sends images, WAV, MP3 and PDF. The Google adapter sends inline bytes. Provider limits still apply.

### What the conversation retains

Generation and review receive the files on every inference in this turn. The thread stores dialogue and can contain details inferred from the files. It never stores the attachments themselves. Supply them again if needed. The JSON chat endpoint accepts text only.

<a id="request-a-typed-reply"></a>

<a id="output"></a>

## Request a typed reply with `output`

`output` describes the final reply your app receives. `MenuMatch` requires the `dish_name` field and rejects extra fields. A missing match is represented by `None`. For example, a match for Margherita pizza prints `Margherita`. A tool’s output schema separately checks the data its handler returns.

You can use either option on its own. Omit `output` for a text reply or omit `files` when the question needs no attachments.

[Attachment fields and invalid replies](../reference/python-inputs.md)
