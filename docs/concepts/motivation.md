# Motivation

In March 2024, I started using a large language model to read wine labels in winecode, an app I build and run. I'd send it a photo and get back the details I needed. For that one exchange, a little work on the prompt went a long way.

Then I added chat.

I'd written tools for the model to use. Getting it to pick the right one, or even to use one at all, was surprisingly hard.

I already had a service layer for the REST API. Why was I describing the same operations all over again for chat? And was I going to have to build a harness to check what the model wanted to do, too?

What got me thinking beyond winecode was seeing people adopt AI assistants like Muse. I started to think that every business app I built would need to support MCP.

So now I needed an MCP server as well?

I could solve all of this once for winecode. But what would I do when I started work on the next app?

The next app would have its own services and its own rules. What I wanted to take with me was a way to [define a tool once](tools.md) and use it in the app, in chat and over MCP. I also wanted to reuse the [checks that help a model follow the user's request](agent-loop.md).

That's why I built Agent Inside.

**More capability, less to learn, less to do.**
