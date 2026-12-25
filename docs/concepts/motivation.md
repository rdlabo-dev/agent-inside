# Why I built Agent Inside

In March 2024, I started using a large language model to read wine labels in winecode, an app I build and run. Send a photo and you get the details of the wine. All it took was a little work on the prompt.

I wanted people to be able to use the app in their own words, too. So I set out to add chat.

That was when I learned I'd have to take features I already offered through a REST API and expose them again as “tools” for the model.

Even then, the model wouldn't always pick the right tool. A better model could only get me so far. Did I really have to build my own agent harness, too?

Meanwhile, people were starting to use AI assistants like Muse, and suddenly I needed to support MCP.

Was I going to have to build it all a third time?

Whether someone uses the app, chat, or MCP, the underlying operation is the same. I wanted to reuse the code and the tests across all three. And if I was going to build a harness, I wanted to use it in the other apps I build and run, too.

That's why I built Agent Inside.

With Agent Inside, you can [define a tool once](tools.md) and call it directly from your app, from AI chat, or over MCP. A built-in [agent harness](agent-loop.md) checks whether the operation the model proposes matches what the user asked for.
