[**TypeScript API**](README.md)

***

# @agent-inside/core/cloudflare

## Functions

### workersJev()

```ts
function workersJev(ai: Binding<"typesafe/jev-1.14.0">, gatewayId: string): DecisionProvider;
```

Review proposals through a Workers AI binding and gateway.

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `ai` | `Binding`\<`"typesafe/jev-1.14.0"`\> |
| `gatewayId` | `string` |

#### Returns

[`DecisionProvider`](@agent-inside.core.md#decisionprovider)

***

### workersProvider()

```ts
function workersProvider(
   ai: Binding<"typesafe/jev-1.14.0"> & Binding<`openai/${string}`>,
   gatewayId: string,
   model: string
): Pick<LanguageModelV4, "doGenerate"> & object;
```

Generate replies with an OpenAI model and review them with Jev through the same Workers AI gateway.

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `ai` | `Binding`\<`"typesafe/jev-1.14.0"`\> & `Binding`\<`` `openai/${string}` ``\> |
| `gatewayId` | `string` |
| `model` | `string` |

#### Returns

`Pick`\<`LanguageModelV4`, `"doGenerate"`\> & `object`
