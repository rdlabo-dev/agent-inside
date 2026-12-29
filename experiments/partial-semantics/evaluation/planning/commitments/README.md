# What was fixed before inference

Run `node check.mjs` here with Node 24. The check regenerates the exact serialized cases, separate answer keys and randomized schedules for both models from the released sources. It verifies the challenge plan, addendum, design and contract against the SHA-256 commitments published on [PR #606](https://github.com/rdlabo-dev/agent-inside/pull/606) before the first challenge request. This checks input integrity. It cannot prove who saw a file or when.

- [Confirmation](confirmation.json) uses the short B4 plan, E3 direct rendering and C5 conditional direct read selected during exploration. The four arms run independently. The [selection manifest](final.lock.sha256) precedes the opening of the 200 questions. [Luna](luna.sha256) and [Terra](terra.sha256) include the question and order digests.
- [Challenge](challenge.json) tests seven arms on 128 more questions. The first four entries are the independent primary runs. Each group of four is shuffled, then the three matched controls are shuffled. [Luna](testLuna.sha256) and [Terra](testTerra.sha256) point to the same [input manifest](counter-lock.sha256) and separate order digests.

These manifests record original run paths and bytes. They include private collection code, the built SDK, generated fixtures and binaries. The published prototype omits model transport and writes no fixture files. Directly running `shasum -c` on these archive manifests in this directory will not work. The offline check covers the parts described above. Raw requests and replies remain outside the repository.
