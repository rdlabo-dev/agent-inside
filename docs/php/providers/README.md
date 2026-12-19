# PHP model providers

Start with the [scripted model](../examples.md) for local testing.
The built-in `ChatCompletions` adapter expects a provider that supports
forced function selection and `parallel_tool_calls`.

## Connect a model

In Laravel, use your configured HTTP client to send Chat Completions
requests. Authorization, timeouts and credentials stay in your app.
This example makes potentially paid model calls. Use your configured
Laravel services and the [inventory service](../tools.md).

```php
use AgentInside\Agent;
use AgentInside\ChatCompletions;
use Illuminate\Support\Facades\Http;

$model = new ChatCompletions(
    config('services.chat.model'),
    fn(array $payload): array => Http::withToken(config('services.chat.key'))
        ->timeout(30)->post(config('services.chat.url'), $payload)->throw()->json(),
);

$agent = new Agent(model: $model, tools: [$inventory->stock(...)]);
echo $agent->run('How many red bottles do we have?');
```

Pass a second model name as `reviewer:` to use it for tool review.
By default both calls use the same model.

A separate reviewer checks each proposed tool call before execution.
Text replies go directly to the caller after a final access check. The host
must decide whether the answer satisfies the request.
When a reviewer flags conflicting arguments, Chat Completions requests
the same tool again. It sends the rejected values as separate untrusted
`rejectedArguments` data for that correction only. The original question
remains the source of the requested value.
An accepted proposal alone cannot approve a write.

See [TypeScript providers](../../typescript/providers/README.md) for
additional adapters and streaming options.
