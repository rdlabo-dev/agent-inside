import type { ReadFactsPlugin } from '@agent-inside/core';

type Dimension = 'length' | 'mass' | 'volume' | 'duration' | 'energy';

/** Convert a named quantity exactly for one reading or an explicit request for each. Omit dimensions to enable all five. */
export declare function unitConversion(options?: { dimensions?: readonly Dimension[] }): ReadFactsPlugin;
