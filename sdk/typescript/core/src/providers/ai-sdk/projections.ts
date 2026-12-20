import type { BoundOptions } from '../../types/tool.js';
import type { PortableRead } from '../../tools/registry.js';

// Session history projections for a public read.
export interface AssistantToolSpec extends BoundOptions {
  tool: PortableRead<object, unknown>;
  retain?(result: unknown): unknown;
  references?(result: unknown): unknown;
}
