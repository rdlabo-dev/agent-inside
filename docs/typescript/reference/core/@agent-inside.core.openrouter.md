[**@agent-inside/core**](README.md)

---

# @agent-inside/core/openrouter

## Functions

### openRouterJev()

```ts
function openRouterJev(decisions: object, model?: string): DecisionProvider;
```

Use OpenRouter for Jev decisions.

#### Parameters

| Parameter          | Type                                                                                                                                                                                                                                                        | Default value         |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| `decisions`        | \{ `create`(`input`: \{ `decisionsRequest`: `DecisionInput` & `object`; \}, `options?`: \{ `signal`: `AbortSignal`; \}): `Promise`\<\{ `answers`: `unknown`; `usage`: \{ `cost?`: `number`; `inputTokens`: `number`; `outputTokens`: `number`; \}; \}\>; \} | `undefined`           |
| `decisions.create` | (`input`: `object`, `options?`: `object`) => `Promise`\<\{ `answers`: `unknown`; `usage`: \{ `cost?`: `number`; `inputTokens`: `number`; `outputTokens`: `number`; \}; \}\>                                                                                 | `undefined`           |
| `model?`           | `string`                                                                                                                                                                                                                                                    | `'typesafe/jev-1.14'` |

#### Returns

[`DecisionProvider`](@agent-inside.core.provider.md#decisionprovider)
