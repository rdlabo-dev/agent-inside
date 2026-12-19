[**@agent-inside/core**](README.md)

---

# @agent-inside/core/portable

## Interfaces

### ToolAccess

The trusted context and optional host checks for one tool request.

#### Type Parameters

| Type Parameter                    |
| --------------------------------- |
| <a id="type-parameter-c"></a> `C` |

#### Properties

##### challenge?

```ts
challenge?: (tool: ToolOperation<never>) => Promise<Response | undefined>;
```

Challenge a disclosable operation that needs additional OAuth consent.

###### Parameters

| Parameter | Type                                                              |
| --------- | ----------------------------------------------------------------- |
| `tool`    | [`ToolOperation`](@agent-inside.core.md#tooloperation)\<`never`\> |

###### Returns

`Promise`\<`Response` \| `undefined`\>

##### consumeApproval?

```ts
consumeApproval?: HostApproval;
```

Match this principal's exact, unexpired approval once and return its business idempotency key.

##### context

```ts
context: C;
```

##### readOnly?

```ts
readOnly?: boolean;
```

Limit this request to reads and proposals, even when a tool can write without confirmation.

## Variables

### tokenIssueScope

```ts
const tokenIssueScope: 'tokens.issue' = 'tokens.issue';
```

Scope required to issue a personal token through delegation.

## Functions

### knownKeys()

```ts
function knownKeys(value: object, keys: readonly string[]): boolean;
```

Check adapter settings without evaluating inherited or non-enumerable accessors.

#### Parameters

| Parameter | Type                |
| --------- | ------------------- |
| `value`   | `object`            |
| `keys`    | readonly `string`[] |

#### Returns

`boolean`

## References

### AgentEvent

Re-exports [AgentEvent](@agent-inside.core.md#agentevent)

---

### PortableTools

Re-exports [PortableTools](@agent-inside.core.md#portabletools)

---

### ToolPreview

Re-exports [ToolPreview](@agent-inside.core.md#toolpreview)

---

### ToolServices

Re-exports [ToolServices](@agent-inside.core.md#toolservices)
