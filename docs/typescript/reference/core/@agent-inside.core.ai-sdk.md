[**@agent-inside/core**](README.md)

---

# @agent-inside/core/ai-sdk

## Interfaces

### AiSdkConnection

A configured AI SDK connection for model selection and generation.

#### Extends

- `AdapterModel`

#### Properties

##### \[connectModel\]

```ts
readonly [connectModel]: (settings: AdapterSettings) => unknown;
```

###### Parameters

| Parameter  | Type              |
| ---------- | ----------------- |
| `settings` | `AdapterSettings` |

###### Returns

`unknown`

###### Overrides

`AdapterModel.[connectModel]`

---

### ModelProvider

AI SDK models already instantiated by the application.

#### Extends

- `Omit`\<`AssistantProvider`, `"model"`\>

#### Properties

##### jev

```ts
jev: DecisionProvider;
```

The classification and review function.

###### Inherited from

`Omit.jev`

##### media?

```ts
media?: Readonly<Record<string, MediaRule>>;
```

###### Inherited from

`Omit.media`

##### model?

```ts
model?: undefined;
```

##### models

```ts
models: Record<Tier, LanguageModel>;
```

##### reviewMedia?

```ts
reviewMedia?: MediaReviewer;
```

Opt in to review of the original image and audio input.

###### Inherited from

`Omit.reviewMedia`

##### transport?

```ts
transport?: undefined;
```

## Type Aliases

### AgentTools

```ts
type AgentTools = Record<string, ManagedEntry<object>>;
```

Tools accepted by the AI SDK adapter.

## Functions

### aiSdk()

#### Call Signature

```ts
function aiSdk(model: LanguageModel): AiSdkConnection;
```

Connect a single model, a tier map with its classifier, or a provider resolving model ids.

##### Parameters

| Parameter | Type            |
| --------- | --------------- |
| `model`   | `LanguageModel` |

##### Returns

[`AiSdkConnection`](#aisdkconnection)

#### Call Signature

```ts
function aiSdk(provider: ModelProvider): AiSdkConnection;
```

Connect a single model, a tier map with its classifier, or a provider resolving model ids.

##### Parameters

| Parameter  | Type                              |
| ---------- | --------------------------------- |
| `provider` | [`ModelProvider`](#modelprovider) |

##### Returns

[`AiSdkConnection`](#aisdkconnection)

#### Call Signature

```ts
function aiSdk(provider: PresetProvider, models?: Partial<Record<Tier, string>>): AiSdkConnection;
```

Connect a single model, a tier map with its classifier, or a provider resolving model ids.

##### Parameters

| Parameter  | Type                                      |
| ---------- | ----------------------------------------- |
| `provider` | `PresetProvider`                          |
| `models?`  | `Partial`\<`Record`\<`Tier`, `string`\>\> |

##### Returns

[`AiSdkConnection`](#aisdkconnection)

#### Call Signature

```ts
function aiSdk(provider: AssistantProvider, models: Tiers): AiSdkConnection;
```

Connect a single model, a tier map with its classifier, or a provider resolving model ids.

##### Parameters

| Parameter  | Type                |
| ---------- | ------------------- |
| `provider` | `AssistantProvider` |
| `models`   | `Tiers`             |

##### Returns

[`AiSdkConnection`](#aisdkconnection)

---

### aiSdkDecisions()

```ts
function aiSdkDecisions(model: LanguageModel): DecisionProvider;
```

Use an existing structured-output model for routing and review without a separate Decisions API.

#### Parameters

| Parameter | Type            |
| --------- | --------------- |
| `model`   | `LanguageModel` |

#### Returns

[`DecisionProvider`](@agent-inside.core.provider.md#decisionprovider)
