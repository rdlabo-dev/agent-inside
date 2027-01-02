import { make } from './harness.mjs';
import { createInterface } from 'node:readline';
const arm = process.argv[2];
const original = JSON.stringify;
let run;
for await (const line of createInterface({ input: process.stdin })) {
  const c = JSON.parse(line);
  if (c) {
    let initial = 0;
    const f = make(c, arm);
    JSON.stringify = (value, ...args) => {
      const text = original(value, ...args);
      if (value?.prompt && value.tools && !initial) initial = Buffer.byteLength(text);
      return text;
    };
    await f();
    JSON.stringify = original;
    run = make(c, arm, c.target ? c.target - initial : 0);
    let json = 0,
      payload = 0;
    JSON.stringify = (value, ...args) => {
      json++;
      if (value?.prompt && value.tools) payload++;
      return original(value, ...args);
    };
    const { schema, calls, plugins, stop } = await run();
    JSON.stringify = original;
    global.gc();
    const start = process.memoryUsage().heapUsed;
    await run();
    const heap = process.memoryUsage().heapUsed - start;
    console.log(original({ json, payload, schema, calls, plugins, heap, stop }));
  } else {
    const start = performance.now();
    await run();
    const ms = performance.now() - start;
    console.log(original([ms, process.memoryUsage.rss()]));
  }
}
