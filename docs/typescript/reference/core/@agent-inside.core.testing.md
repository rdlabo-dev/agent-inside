[**@agent-inside/core**](README.md)

---

# @agent-inside/core/testing

## Interfaces

### StoreTestOptions

Configure the thread store contract tests.

#### Properties

##### requireLock?

```ts
readonly requireLock?: boolean;
```

Require `withLock` to be implemented (recommended for multi-worker stores).

## Type Aliases

### ThreadStoreFactory

```ts
type ThreadStoreFactory = () => ThreadStore | Promise<ThreadStore>;
```

Create a thread store for contract testing.

#### Returns

\| [`ThreadStore`](@agent-inside.core.md#threadstore)
\| `Promise`\<[`ThreadStore`](@agent-inside.core.md#threadstore)\>

## Functions

### testThreadStore()

```ts
function testThreadStore(storeOrFactory: ThreadStore | ThreadStoreFactory, options?: StoreTestOptions): Promise<void>;
```

Verify that a custom `ThreadStore` satisfies Agent Inside's persistence,
key-isolation, locking, and approval/idempotency contracts.

#### Parameters

| Parameter        | Type                                                                                                 |
| ---------------- | ---------------------------------------------------------------------------------------------------- |
| `storeOrFactory` | \| [`ThreadStore`](@agent-inside.core.md#threadstore) \| [`ThreadStoreFactory`](#threadstorefactory) |
| `options?`       | [`StoreTestOptions`](#storetestoptions)                                                              |

#### Returns

`Promise`\<`void`\>
