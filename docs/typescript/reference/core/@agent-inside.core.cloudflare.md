[**@agent-inside/core**](README.md)

---

# @agent-inside/core/cloudflare

## Interfaces

### WorkersProviderOptions

Request overrides and the default generation output limit.

#### Properties

##### decide?

```ts
decide?: (...args: [input: DecisionInput, signal?: AbortSignal, requestTimeoutMs?: number]) => Promise<ModelUsage & object | undefined>;
```

Defaults to the routine Responses model.

###### Parameters

| Parameter | Type                                                                                  |
| --------- | ------------------------------------------------------------------------------------- |
| ...`args` | \[`input`: `DecisionInput`, `signal?`: `AbortSignal`, `requestTimeoutMs?`: `number`\] |

###### Returns

`Promise`\<`ModelUsage` & `object` \| `undefined`\>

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
type WorkersProviderBinding = Binding<ResponsesModel>;
```

Workers AI binding for Responses requests.

## Functions

### workersProvider()

```ts
function workersProvider(
  ai: WorkersProviderBinding,
  gatewayId: string,
  options: WorkersProviderOptions,
): StructuredFactory & object;
```

Run a Responses transport through an existing Workers binding.

#### Parameters

| Parameter   | Type                                                |
| ----------- | --------------------------------------------------- |
| `ai`        | [`WorkersProviderBinding`](#workersproviderbinding) |
| `gatewayId` | `string`                                            |
| `options`   | [`WorkersProviderOptions`](#workersprovideroptions) |

#### Returns

`StructuredFactory` & `object`
