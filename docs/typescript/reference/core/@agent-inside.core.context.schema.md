[**@agent-inside/core**](README.md)

---

# @agent-inside/core/context/schema

## Variables

### storedCheckpoint

```ts
const storedCheckpoint: ZodObject<
  {
    constraints: ZodOptional<ZodArray<ZodString>>;
    summary: ZodString;
    through: ZodString;
  },
  $strict
>;
```

Trusted storage only. The host must match through to an authorized reply.
