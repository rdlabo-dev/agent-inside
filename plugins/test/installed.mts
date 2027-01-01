import type { AgentPlugin } from '@agent-inside/core';
import { factories } from './factories.mts';

export const plugins: readonly AgentPlugin[] = factories.map(make => make());
