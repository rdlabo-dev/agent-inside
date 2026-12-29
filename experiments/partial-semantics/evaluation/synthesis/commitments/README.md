# What was frozen

The [pull request](https://github.com/rdlabo-dev/agent-inside/pull/606) recorded the design, task and selection hashes before new development responses, then the finalist list, its meters and the two remaining run manifests before independent requests. These are the original collector manifests. Paths inside them describe the collection environment. They are evidence of the inputs, not install instructions.

| Stage | Original records | Public check |
| --- | --- | --- |
| Before the screen | [Protocol and grid](inputs.sha256), [adapters, fixtures and archived responses](synthesis-lock.sha256), [run](synDev.sha256) | [Rebuild inputs and schedule](../check.mjs) |
| Before the independent tests | [Meters](meters.sha256), [independent run](synFinal.sha256), [external adapter and settings](arms.lock.json) | [Rebuild schedule and ranking](../verify.mjs), [regenerate the τ² manifest](../tau/README.md) |

The commitments to `meters.sha256`, `synFinal.sha256` and `arms.lock.json` use the files in this directory. The compact schedules hash `JSON.stringify(blocks)`. The collection manifests also include the separate hashes for files with indentation and a trailing newline.

The [step-limit amendment](../limit.md) as first published consists of the first 2,032 bytes, through the last bullet before the findings. Its SHA-256 is `7985993b3a528fb5ca5a8a9a946653c6e6af034984356be9f4e284a4d09c0b93`. The intermediate formatted independent scorer had SHA-256 `8efee096c7dd5a88bb0152bbb230fdfe06cf29012a2514e6e7fa826c07e14330`. The [holdout instructions](../holdout/README.md) give the original and final hashes.

The public files follow the repository's function conventions. Top-level arrow helpers in `display.mjs`, `meters.mjs` and the [independent scorer](../holdout/README.md) became function declarations. The [public input hashes](../inputs.sha256) and [public meter hashes](../meters.sha256) refer to those versions. Replaying the recorded development and independent paths with the formatted adapters gave the same decisions and grades. The rule, prompts, interventions and keys did not change. The [external hook](../tau/hook.mjs) uses relative imports into the published tree and reads the same frozen list from the meters. Provider transport, credentials, raw responses and private service logs are excluded.
