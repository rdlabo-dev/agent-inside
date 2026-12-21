import { createAgent } from '@agent-inside/core';
import { sdkOptions } from '../../../../test/model-fixture.mjs';
// Fixtures provide raw model connections. Registration and execution always use the public API.

export function fixtureAgent({ provider, tools, storage, execution, models, modelInputBytes, ...rest }) {
  const direct = typeof provider === 'function' || (provider && 'transport' in provider);
  const model =
    direct && Object.assign(typeof provider === 'function' ? provider.bind(null) : {}, provider, models && { models });
  const connection = direct ? { model } : sdkOptions(provider, models);
  return createAgent({ ...connection, modelInputBytes, tools, storage, ...execution, ...rest });
}
