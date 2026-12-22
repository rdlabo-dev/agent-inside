# Inputs and outputs · Python

Pass `files` or `output` to `agent.run` or `thread.run` for one turn. These examples use an [agent](agent.md) with a [configured model](models.md).

## Send an image

Supply JPEG bytes from your app. Choose a model that accepts images.

```python
await agent.run("How many seats are in this photo?", files=[("image/jpeg", photo_bytes)])
```

## Send multiple files

Pass images, audio and documents together in order. Use pairs of MIME type and bytes.

```python
await agent.run("Compare the two recordings with the agenda.", files=[
    ("audio/wav", first), ("audio/mpeg", second), ("application/pdf", agenda)
])
```

Enforce file counts, sizes and allowed content in your app before calling the SDK. Check that the model and reviewer both support every format. The Chat Completions adapter sends images, WAV, MP3 and PDF. The Google adapter sends inline bytes. Provider limits still apply.

Generation and review receive the files on every inference in this turn. The thread stores dialogue and can contain details inferred from the files. It never stores the attachments themselves. Supply them again if needed. The JSON chat endpoint accepts text only.

## Request a typed reply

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

You can combine `files` and `output`. Check for an interrupt before using the answer. Invalid answers get one answer-only retry within the remaining budget and are never saved. A valid shape cannot establish factual accuracy. Receipts come directly from the service without another generation.
