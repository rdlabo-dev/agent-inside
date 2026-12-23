# Inputs and outputs · Python

Pass `files` or `output` to `agent.run` or `thread.run` for one turn. In the [chat example](agent.md), replace the first `agent.run` call and its print block inside `async with AsyncOpenAI() as client:`. Keep the client open while awaiting each call.

<a id="send-an-image"></a>
<a id="send-multiple-files"></a>

## files

Pass one or more files in order. Pair each MIME type with its bytes. Add a nonblank string as the third item for a filename, such as `("application/pdf", menu_pdf, "menu.pdf")`. Custom adapters receive the same two or three items. Chat Completions uses filenames for PDFs. Google receives them as display names.

```python
await agent.run("Which dish on the menu is in this photo?", files=[
    ("image/jpeg", photo_bytes), ("application/pdf", menu_pdf)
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
if answer.output is not None:
    print(answer.output.count)
```

You can combine `files` and `output`. Check for pending approval before using the answer. Invalid answers get one answer-only retry within the remaining budget and are never saved. A valid shape cannot establish factual accuracy. Receipts come directly from the service without another generation.
