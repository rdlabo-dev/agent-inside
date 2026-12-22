# Motivation

In March 2024, I started using a large language model to read wine labels in winecode, an app I build and run. I'd send a photo and get the details back. A few tweaks to the prompt were enough.

Then I added chat.

Getting the model to use the right tool was hard. Sometimes it wouldn't use a tool at all.

My REST API already had a service layer. Why was I implementing the same operations again as tools for chat? And did I have to build my own harness to check the model's calls?

As people started using assistants like Muse, I could imagine them wanting to use my apps from the assistant they already had. I began to think every business app I built would need an MCP server, too.

Was I going to build all of that again for each app?

That's why I built Agent Inside. In each app, I can [define a tool once](tools.md) and call it directly, from chat or over MCP. Across apps, I can reuse the [harness that checks proposed calls against the user's request](agent-loop.md).
