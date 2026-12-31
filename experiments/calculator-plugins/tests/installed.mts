import type { ReadFactsPlugin } from '@agent-inside/core';
import * as factories from '@agent-inside/plugins';

export const plugins: readonly ReadFactsPlugin[] = Object.values(factories).map(make => make());
