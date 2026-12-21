# Moving to the standalone build

Resolve pending writes with the original service before switching. Start a new storage namespace. The new runtime does not read previous checkpoints, pending offers or approval journals. Never replay an old approval against a new tool.

| Previous experience | Standalone experience |
| --- | --- |
| A function exposed in the app, chat and MCP | One typed read. Explicitly enable MCP exposure. |
| Model selection and separate review services | One model by default. Override review with `decide` or `reviewer`. No tier selection. |
| Direct action execution or a host approval journal | Start a fresh thread and call [propose](drafts.md) for preview, explicit approval and receipt recovery. |
| Chat and resume HTTP handlers | One authenticated endpoint for a question, decision or restore. |
| Separate authentication or personal token stores | Reuse verified host identity or an existing OAuth issuer. No token administration. |
| Typed replies and attachments | Per-turn schema and transient image inputs. Audio and file management are outside this build. |
| Long-running conversations | Bounded recent dialogue. No automatic summary. |
| Automatic result slicing | Return a page from the business service and declare its cursor in the tool. |
| Dedicated tracing package | Progress callback and reported token usage. No bundled exporter. |
| Framework and deployment examples | Runnable service, HTTP, SQL and MCP cases in [test](../test) and the [Playground](../playground). |

The [earlier source](https://github.com/rdlabo-dev/agent-inside/tree/3d41b0a2198b9227476de00765d27fc3dd6f43ca) includes the retired integrations, evaluation suites and Serverless NestJS example. The [comparison](../BUILD.md#offline-comparison-and-playground) scores observable business calls separately from exact answers. It does not establish live model accuracy.
