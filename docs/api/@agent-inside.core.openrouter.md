[**TypeScript API**](README.md)

***

# @agent-inside/core/openrouter

## Functions

### openRouterJev()

```ts
function openRouterJev(decisions: object): DecisionProvider;
```

Use an OpenRouter Decisions client for Jev reviews.

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `decisions` | \{ `create`(`input`: \{ `decisionsV1Request`: `object` & `object`; \}, `options?`: \{ `signal`: `AbortSignal`; \}): `Promise`\<\{ `answers`: `unknown`; `truncated?`: `boolean`; `usage`: \{ `inputTokens`: `number`; `outputTokens`: `number`; \}; \}\>; \} |
| `decisions.create` | (`input`: `object`, `options?`: `object`) => `Promise`\<\{ `answers`: `unknown`; `truncated?`: `boolean`; `usage`: \{ `inputTokens`: `number`; `outputTokens`: `number`; \}; \}\> |

#### Returns

[`DecisionProvider`](@agent-inside.core.md#decisionprovider)
