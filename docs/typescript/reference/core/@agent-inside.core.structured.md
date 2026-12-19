[**@agent-inside/core**](README.md)

---

# @agent-inside/core/structured

## Interfaces

### ToolCall

A model's requested operation and arguments, optionally accompanied by a provider-side result or error.

#### Properties

##### args

```ts
args: unknown;
```

##### error?

```ts
error?: string;
```

##### id?

```ts
id?: string;
```

##### invalid?

```ts
invalid?: boolean;
```

Set when the provider rejected the arguments so the local handler never runs.

##### name

```ts
name: string;
```

##### providerExecuted?

```ts
providerExecuted?: boolean;
```

Set when the provider already ran the tool so the local handler never repeats the call.

##### result?

```ts
result?: unknown;
```
