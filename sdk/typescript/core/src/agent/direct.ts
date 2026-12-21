import { toolEntries, type ToolOperation } from '../tools/registry.js';
import type { DecisionProvider } from '../types/provider.js';
import type { ModelFacts, Runtime } from '../types/runtime.js';
import { modelIds } from '../providers/models.js';
import { responseRunner, responseTools } from './response.js';
import { prepareStructured, type Provider } from './structured.js';

export function isDirect(provider: unknown): provider is Provider & ModelFacts {
  return (
    !!provider &&
    (typeof provider === 'function' || (typeof provider === 'object' && 'transport' in provider)) &&
    'models' in provider
  );
}

export function directAssistant(
  provider: Provider & ModelFacts,
  tools: Record<string, ToolOperation<object>> = {},
  override?: { decide: DecisionProvider; automatic: boolean },
): Runtime {
  const { modelInputBytes } = provider;
  if ('model' in provider) throw new TypeError('Choose one model provider or direct transport');
  const catalog = toolEntries(tools).map(({ name, operation }) => {
    if (!operation) throw new TypeError('Register direct model tools with tool(): ' + name);
    return operation;
  });
  const names = catalog.map(tool => tool.name).sort();
  const models = modelIds(provider.models);
  const replies = responseTools(catalog);
  const connection = prepareStructured({ provider, models, modelInputBytes });
  if (override) Object.assign(connection, override);

  return {
    catalog,
    names,
    supportsMaxOutputTokens: connection.supportsMaxOutputTokens,
    run: responseRunner({ connection, tools: replies }),
  };
}
