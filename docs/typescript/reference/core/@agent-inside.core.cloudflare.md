[**@agent-inside/core**](README.md)

---

# @agent-inside/core/cloudflare

## Interfaces

### JevBinding

Workers AI gateway operations required for Jev decisions.

#### Methods

##### run()

```ts
run(
   model: "typesafe/jev-1.14.0",
   input: Record<string, unknown>,
   options: object
): Promise<unknown>;
```

Run the selected model through the configured gateway.

###### Parameters

| Parameter                          | Type                                                                                                                   |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `model`                            | `"typesafe/jev-1.14.0"`                                                                                                |
| `input`                            | `Record`\<`string`, `unknown`\>                                                                                        |
| `options`                          | \{ `gateway`: \{ `collectLog`: `boolean`; `id`: `string`; `requestTimeoutMs`: `number`; `skipCache`: `boolean`; \}; \} |
| `options.gateway`                  | \{ `collectLog`: `boolean`; `id`: `string`; `requestTimeoutMs`: `number`; `skipCache`: `boolean`; \}                   |
| `options.gateway.collectLog`       | `boolean`                                                                                                              |
| `options.gateway.id`               | `string`                                                                                                               |
| `options.gateway.requestTimeoutMs` | `number`                                                                                                               |
| `options.gateway.skipCache`        | `boolean`                                                                                                              |

###### Returns

`Promise`\<`unknown`\>

---

### ResponsesBinding

Workers AI operations required to generate responses.

#### Methods

##### run()

```ts
run(
   model: `openai/${string}`,
   input: Record<string, unknown>,
   options: object
): Promise<unknown>;
```

Run the selected model through the configured gateway.

###### Parameters

| Parameter                          | Type                                                                                                                   |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `model`                            | `` `openai/${string}` ``                                                                                               |
| `input`                            | `Record`\<`string`, `unknown`\>                                                                                        |
| `options`                          | \{ `gateway`: \{ `collectLog`: `boolean`; `id`: `string`; `requestTimeoutMs`: `number`; `skipCache`: `boolean`; \}; \} |
| `options.gateway`                  | \{ `collectLog`: `boolean`; `id`: `string`; `requestTimeoutMs`: `number`; `skipCache`: `boolean`; \}                   |
| `options.gateway.collectLog`       | `boolean`                                                                                                              |
| `options.gateway.id`               | `string`                                                                                                               |
| `options.gateway.requestTimeoutMs` | `number`                                                                                                               |
| `options.gateway.skipCache`        | `boolean`                                                                                                              |

###### Returns

`Promise`\<`unknown`\>

---

### WorkersProviderOptions

Request overrides and the default generation output limit.

#### Properties

##### deadlineMs?

```ts
deadlineMs?: number;
```

Total time from provider connection, shared by decisions, generation and retries.

##### maxOutputTokens?

```ts
maxOutputTokens?: number;
```

##### settings?

```ts
settings?: (model: string) => object;
```

Per-model overrides replace the default output cap and reasoning effort.

Resolve the request settings for a model.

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

##### timeoutMs?

```ts
timeoutMs?: number;
```

Per-generation timeout in milliseconds.

## Type Aliases

### WorkersProviderBinding

```ts
type WorkersProviderBinding = JevBinding & ResponsesBinding;
```

Workers AI binding supporting both decisions and generation.

## Functions

### workersJev()

```ts
function workersJev(ai: JevBinding, gatewayId: string): DecisionProvider;
```

Jev decision function backed by the Workers AI gateway.

#### Parameters

| Parameter   | Type                        |
| ----------- | --------------------------- |
| `ai`        | [`JevBinding`](#jevbinding) |
| `gatewayId` | `string`                    |

#### Returns

[`DecisionProvider`](@agent-inside.core.provider.md#decisionprovider)

---

### workersProvider()

```ts
function workersProvider(
  ai: WorkersProviderBinding,
  gatewayId: string,
  options?: WorkersProviderOptions,
): StructuredFactory & object;
```

Structured provider (Jev + Responses transport) backed by Workers bindings.

#### Parameters

| Parameter   | Type                                                |
| ----------- | --------------------------------------------------- |
| `ai`        | [`WorkersProviderBinding`](#workersproviderbinding) |
| `gatewayId` | `string`                                            |
| `options?`  | [`WorkersProviderOptions`](#workersprovideroptions) |

#### Returns

`StructuredFactory` & `object`
