# Motivation

A restaurant already knows which tables are free. Its booking service knows who can change a reservation and how much the change costs. Adding chat raises a question. How much of that code should you have to write again?

Agent Inside grew out of a repository that began with [Serverless NestJS](../../examples/typescript/serverless-nestjs/README.md) in 2018. The starting point is still an application with its own rules.

Wrap one function as a [tool](tools.md). Call it from the app, give it to an in-app assistant or expose it over MCP. Only the assistant needs a model.

The person using the app should be able to ask “What would four guests cost?” without changing a booking. The [harness](agent-loop.md) checks the proposed operation against the request. The app shows the consequences and the guest decides whether to proceed.
