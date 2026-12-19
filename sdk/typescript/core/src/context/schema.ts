import { z } from 'zod';
import { maxStatements, maxStatementLength } from './retention.js';

/** Trusted storage only. The host must match through to an authorized reply. */
export const storedCheckpoint = z.strictObject({
  through: z.string().min(1),
  summary: z.string().min(1),
  constraints: z.array(z.string().min(1).max(maxStatementLength)).max(maxStatements).optional(),
});
