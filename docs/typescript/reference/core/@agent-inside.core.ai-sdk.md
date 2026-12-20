[**@agent-inside/core**](README.md)

---

# @agent-inside/core/ai-sdk

## Type Aliases

### AgentOptions

```ts
type AgentOptions<C extends object = object, N extends string = string> = Settings &
  (object extends C ? object : object);
```

AI SDK generation, review and named tools for one agent.

#### Type Parameters

| Type Parameter                                       | Default type |
| ---------------------------------------------------- | ------------ |
| <a id="type-parameter-c"></a> `C` _extends_ `object` | `object`     |
| <a id="type-parameter-n"></a> `N` _extends_ `string` | `string`     |

## Functions

### createAgent()

```ts
function createAgent<O extends ModelFacts & object & object>(
  input: O &
    (object extends O['tools']
      ? unknown
      : O extends AgentOptions<object, string> | AgentOptions<never, string>
        ? unknown
        : never) &
    ExactKeys<O, AgentOptions<object, string>> &
    (O['model'] extends Readonly<Record<Tier, LanguageModel>> ? object : unknown),
): AgentOf<ToolOptions<O>>;
```

Create an agent with an AI SDK model and optional independent decisions.

#### Type Parameters

| Type Parameter                                                                 |
| ------------------------------------------------------------------------------ |
| <a id="type-parameter-o"></a> `O` _extends_ `ModelFacts` & `object` & `object` |

#### Parameters

| Parameter | Type                                                                                                                                                                                                                                                                                                                                                                                               |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `input`   | `O` & (`object` _extends_ `O`\[`"tools"`\] ? `unknown` : `O` _extends_ \| [`AgentOptions`](#agentoptions)\<`object`, `string`\> \| [`AgentOptions`](#agentoptions)\<`never`, `string`\> ? `unknown` : `never`) & `ExactKeys`\<`O`, [`AgentOptions`](#agentoptions)\<`object`, `string`\>\> & (`O`\[`"model"`\] _extends_ `Readonly`\<`Record`\<`Tier`, `LanguageModel`\>\> ? `object` : `unknown`) |

#### Returns

[`AgentOf`](@agent-inside.core.md#agentof)\<`ToolOptions`\<`O`\>\>

---

### decisions()

```ts
function decisions(model: LanguageModel): DecisionProvider;
```

Use an existing structured-output model for routing and review without a separate Decisions API.

#### Parameters

| Parameter | Type            |
| --------- | --------------- |
| `model`   | `LanguageModel` |

#### Returns

[`DecisionProvider`](@agent-inside.core.provider.md#decisionprovider)

## References

### AgentOf

Re-exports [AgentOf](@agent-inside.core.md#agentof)
