[**@agent-inside/core**](README.md)

---

# @agent-inside/core/cloudflare

## Interfaces

### WorkersProviderOptions

Request overrides and the default generation output limit.

#### Properties

##### maxOutputTokens?

```ts
maxOutputTokens?: number;
```

##### models

```ts
models: string | (Readonly<Record<Tier, string>>);
```

OpenAI model IDs without the gateway prefix.

##### timeoutMs?

```ts
timeoutMs?: number;
```

Per-generation timeout in milliseconds, at least 1000.

#### Methods

##### settings()?

```ts
settings?(model: string): object;
```

Per-model settings cannot exceed an explicit shared output cap.

###### Parameters

| Parameter | Type     |
| --------- | -------- |
| `model`   | `string` |

###### Returns

`object`

###### effort

```ts
effort: 'low' | 'medium' | 'high';
```

###### maxOutputTokens

```ts
maxOutputTokens: number;
```

## Type Aliases

### WorkersProviderBinding

```ts
type WorkersProviderBinding = Binding<typeof jevModel> & Binding<ResponsesModel>;
```

Workers AI binding supporting both decisions and generation.

## Functions

### workersJev()

```ts
function workersJev(ai: Binding<'typesafe/jev-1.14.0'>, gatewayId: string): DecisionProvider;
```

Jev decision function backed by the Workers AI gateway.

#### Parameters

| Parameter   | Type                                 |
| ----------- | ------------------------------------ |
| `ai`        | `Binding`\<`"typesafe/jev-1.14.0"`\> |
| `gatewayId` | `string`                             |

#### Returns

[`DecisionProvider`](@agent-inside.core.provider.md#decisionprovider)

---

### workersProvider()

```ts
function workersProvider(
  ai: WorkersProviderBinding,
  gatewayId: string,
  options: WorkersProviderOptions,
): DirectProvider<string>;
```

Structured provider (Jev + Responses transport) backed by Workers bindings.

#### Parameters

| Parameter   | Type                                                |
| ----------- | --------------------------------------------------- |
| `ai`        | [`WorkersProviderBinding`](#workersproviderbinding) |
| `gatewayId` | `string`                                            |
| `options`   | [`WorkersProviderOptions`](#workersprovideroptions) |

#### Returns

[`DirectProvider`](@agent-inside.core.provider.md#directprovider)\<`string`\>

## References

### DirectProvider

Re-exports [DirectProvider](@agent-inside.core.provider.md#directprovider)
