import type { ReadFactsPlugin } from '@agent-inside/core';
import { factories } from './factories.mts';

export const plugins: readonly ReadFactsPlugin[] = factories.map(make => make());
