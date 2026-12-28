// Exact, evaluation-only token counts of plain text under this encoding.
// Tokens for model-specific wrappers are obtained only from observations.
import { Tiktoken } from 'js-tiktoken/lite';
import o200k from 'js-tiktoken/ranks/o200k_base';
const enc = new Tiktoken(o200k);
export function tokens(s) {
  return enc.encode(s, [], []).length;
}
