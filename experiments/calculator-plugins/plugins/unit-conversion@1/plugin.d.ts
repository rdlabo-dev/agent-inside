import type { ReadFactsPlugin } from '@agent-inside/core';

type Dimension = 'length' | 'mass' | 'volume' | 'duration' | 'energy';

/** Convert one named measurement exactly. Omit dimensions to support all five quantities. */
export declare function unitConversion(options?: { dimensions?: readonly Dimension[] }): ReadFactsPlugin;
