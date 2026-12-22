# Moving to the standalone build

Resolve pending writes with the original service before switching. Start a new storage namespace. The new runtime does not read previous checkpoints, pending offers or approval journals. Never replay an old approval against a new tool.

| Previous experience | Standalone experience |
| --- | --- |
| A function exposed in the app, chat and MCP | One typed read. Explicitly enable MCP exposure. |
| Model selection and separate review services | One model by default. Override review with `reviewer`. For dedicated text review, use `provider.decisionModel(id)` in TypeScript or `provider.decision_model(id)` in Python. See [models](models.md#choose-a-separate-reviewer). |
| Direct action execution or a host approval journal | Use [a model-free agent](drafts.md) for preview, explicit approval and receipt recovery. |
| Chat and resume HTTP handlers | One authenticated endpoint for a question, decision or restore. |
| Separate authentication or personal token stores | Reuse verified host identity or an existing OAuth issuer. No token administration. |
| Typed replies and attachments | Replace `images` with `files` for transient images, audio and documents. Set upload limits in your app. Custom Python model methods now receive `files`. |
| Long-running conversations | Bounded recent dialogue. No automatic summary. |
| Automatic result slicing | Return a page from the business service and declare its cursor in the tool. |
| Dedicated tracing package | Progress callback and reported token usage. No bundled exporter. |
| Framework and deployment examples | [Serverless NestJS](../examples/typescript/serverless-nestjs/) and runnable service, HTTP, SQL and MCP cases in [test](../test) and the [Playground](../playground). |

The [earlier source](https://github.com/rdlabo-dev/agent-inside/tree/3d41b0a2198b9227476de00765d27fc3dd6f43ca) includes the retired integrations and evaluation suites. The [comparison](../BUILD.md#offline-comparison-and-playground) scores observable business calls separately from exact answers. It does not establish live model accuracy.

## Updating an earlier standalone build

Use the top-level `result.actionId` in place of `result.interrupt.interruptId`. Pass `actionId` to `resume` and use it in place of `idempotencyKey` in the tool and receipt lookup. In Python, replace `result.interrupt.id`, `interrupt_id` and `idempotency_key` with `result.action_id` and the `action_id` keyword. The MCP host approval callback receives the ID alongside the preview. Update HTTP clients and handlers together. This rename keeps the standalone storage format.

Use the preview's `revision` in the execution callback in place of `expectedVersion` or `expected_version`. In JavaScript, update the callback and any code that copies its options. Reading the old property directly throws. A copy may simply omit it. Check that the service rejects a missing or stale revision without writing. If a callback fails after approval, restore the original thread before retrying.

If a Python action already has a business argument named `revision`, give that input a distinct name in the tool and map it to your service. Review outstanding offers before changing a tool's input contract.

In TypeScript, rename `decide` to `reviewer` on the agent and on custom models that supply a default reviewer. The provider factory names stay the same. Call read tools directly in both languages and declare access with `enabled`. Python's adapter-only `invoke` and `allowed` are now private.

### TypeScript tool inference

Prefer `createAgent({ model, tools, storage, version })`. TypeScript can then check action names and inputs in model-free runs, require storage and a version for known actions, and expose approval methods for a known action thread.

If you previously wrote `createAgent<Context>(...)`, omit the type argument or specify both `createAgent<Context, typeof tools>(...)`. With only `Context`, TypeScript defaults the tool map to a dynamic registry. It cannot catch missing storage or version, misspelled direct action names or invalid direct inputs. Calls to `restore()` and `resume()` may now report TS2722. For a genuinely dynamic registry, check that the method exists before offering approval. The SDK still validates registered tools and inputs at runtime.
