# Attach files and get a typed reply · Python

A guest sends a photo and a PDF menu. Ask for the name of the dish and display it in your app.

Use the agent and storage from [Quick Start](README.md#2-use-the-tool-in-chat) with a model that supports both files. Pass the JPEG and PDF bytes as `photo_bytes` and `menu_pdf` inside the open client block.

<a id="send-an-image"></a>
<a id="send-multiple-files"></a>
<a id="files"></a>

## Attach a photo and a menu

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

For a photo alone, remove the PDF from `files` and ask “What dish is this?”

Check file type and size before sending. Both the model and reviewer receive the files. Attach them again if the next turn needs them.

<a id="request-a-typed-reply"></a>

<a id="output"></a>

## Get a typed reply

`output` describes the final reply your app receives. `MenuMatch` requires the `dish_name` field and rejects extra fields. A missing match is represented by `None`. For example, a match for Margherita pizza prints `Margherita`. A tool’s output schema separately checks the data its handler returns.

You can use either option on its own. Omit `output` for a text reply or omit `files` when the question needs no attachments.

[Attachment fields and invalid replies](../reference/python-inputs.md)
