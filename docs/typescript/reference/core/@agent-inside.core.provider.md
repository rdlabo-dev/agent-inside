[**@agent-inside/core**](README.md)

---

# @agent-inside/core/provider

## Interfaces

### DirectProvider()

Bind a transport to the provider's configured model tiers.

#### Type Parameters

| Type Parameter                                         |
| ------------------------------------------------------ |
| <a id="type-parameter-id"></a> `Id` _extends_ `string` |

```ts
DirectProvider(selected: Record<Tier, string>): object;
```

Bind a transport to the provider's configured model tiers.

#### Parameters

| Parameter  | Type                         |
| ---------- | ---------------------------- |
| `selected` | `Record`\<`Tier`, `string`\> |

#### Returns

##### decide

```ts
decide: DecisionProvider;
```

Classify requests and review proposed responses.

##### transport

```ts
transport: StructuredTransport;
```

Send a structured query to the selected model and return its response and usage.

#### Properties

##### models

```ts
readonly models: Readonly<Record<Tier, Id>>;
```

---

### ProviderOptions

Model identifiers, capabilities and callbacks for a direct provider.

#### Type Parameters

| Type Parameter                                           |
| -------------------------------------------------------- |
| <a id="type-parameter-id-1"></a> `Id` _extends_ `string` |

#### Properties

##### capabilities?

```ts
readonly capabilities?: Readonly<Record<NoInfer<Id>, ModelCapabilities>>;
```

Defaults to tool support without a guaranteed output cap.

##### decide?

```ts
readonly decide?: string | DecisionProvider;
```

Classify requests and review proposals. By default the agent uses the generation transport.

##### generate

```ts
readonly generate: StructuredTransport;
```

Send a structured query to the selected model and return its response and usage.

##### models

```ts
readonly models: Id | Readonly<Record<Tier, Id>>;
```

## Type Aliases

### DecisionProvider

```ts
type DecisionProvider = (input: DecisionInput, signal?: AbortSignal) => Promise<(ModelUsage & object) | undefined>;
```

Classification and review decision callback for a provider.

#### Parameters

| Parameter | Type            |
| --------- | --------------- |
| `input`   | `DecisionInput` |
| `signal?` | `AbortSignal`   |

#### Returns

`Promise`\<`ModelUsage` & `object` \| `undefined`\>

---

### StructuredTransport

```ts
type StructuredTransport = (
  query: StructuredQuery & object,
  selected?: (name: string) => Promise<void>,
) => Promise<Inference>;
```

Send one model request and report its answer, tool calls or unavailability along with token usage.

#### Parameters

| Parameter   | Type                                      |
| ----------- | ----------------------------------------- |
| `query`     | `StructuredQuery` & `object`              |
| `selected?` | (`name`: `string`) => `Promise`\<`void`\> |

#### Returns

`Promise`\<`Inference`\>

## Functions

### defineProvider()

```ts
function defineProvider<Id extends string>(options: ProviderOptions<Id>): DirectProvider<Id>;
```

Connect a model service to the built-in reviewed tool loop.

#### Type Parameters

| Type Parameter                                           |
| -------------------------------------------------------- |
| <a id="type-parameter-id-2"></a> `Id` _extends_ `string` |

#### Parameters

| Parameter | Type                                          |
| --------- | --------------------------------------------- |
| `options` | [`ProviderOptions`](#provideroptions)\<`Id`\> |

#### Returns

[`DirectProvider`](#directprovider)\<`Id`\>

---

### openAICompatible()

```ts
function openAICompatible<Id extends string>(options: object): DirectProvider<Id>;
```

Direct Chat Completions connection with independent routing and review requests.

#### Type Parameters

| Type Parameter                                           |
| -------------------------------------------------------- |
| <a id="type-parameter-id-3"></a> `Id` _extends_ `string` |

#### Parameters

| Parameter         | Type                                                                                                                          |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `options`         | \{ `apiKey`: `string`; `baseURL`: `string`; `decide?`: `string` \| [`DecisionProvider`](#decisionprovider); `model`: `Id`; \} |
| `options.apiKey`  | `string`                                                                                                                      |
| `options.baseURL` | `string`                                                                                                                      |
| `options.decide?` | `string` \| [`DecisionProvider`](#decisionprovider)                                                                           |
| `options.model`   | `Id`                                                                                                                          |

#### Returns

[`DirectProvider`](#directprovider)\<`Id`\>
