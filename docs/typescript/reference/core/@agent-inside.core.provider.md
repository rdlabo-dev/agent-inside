[**@agent-inside/core**](README.md)

---

# @agent-inside/core/provider

## Interfaces

### DirectProvider

A connection ready to use with the configured model tiers.

#### Type Parameters

| Type Parameter                                         |
| ------------------------------------------------------ |
| <a id="type-parameter-id"></a> `Id` _extends_ `string` |

#### Properties

##### decide

```ts
readonly decide: DecisionProvider;
```

Classify requests and review proposed responses.

##### models

```ts
readonly models: Readonly<Record<Tier, Id>>;
```

##### transport

```ts
readonly transport: StructuredTransport;
```

Send a structured query to the selected model and return its response and usage.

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

### Provider

```ts
type Provider = Transport & object;
```

A provider that also ships default model ids per tier.

#### Type Declaration

##### models

```ts
models: Record<Tier, string>;
```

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
