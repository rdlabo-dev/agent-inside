import { toolEntries, type ToolOperation } from '../tools/registry.js';
import type { ModelFacts, Runtime } from '../types/runtime.js';
import { responseRunner, textPlan, resolveModels } from './response.js';
import type { Provider } from './structured.js';

type DirectAssistantOptions = ModelFacts & {
  provider: Provider;
  tools?: Record<string, ToolOperation<object>>;
};

export function isDirect(options: { provider?: unknown }): options is DirectAssistantOptions {
  const provider = options.provider;
  return (
    !!provider &&
    (typeof provider === 'function' || (typeof provider === 'object' && 'transport' in provider)) &&
    'models' in provider
  );
}

export function directAssistant(options: DirectAssistantOptions): Runtime {
  if ('model' in options.provider) throw new TypeError('Choose one model provider or direct transport');
  const { tools, provider, ...plan } = options;
  const catalog = toolEntries(tools === undefined ? {} : tools).map(({ name, operation }) => {
    if (!operation) throw new TypeError('Register direct model tools with tool(): ' + name);
    return operation;
  });
  const names = catalog.map(tool => tool.name).sort();
  const settings = textPlan({ ...plan, provider, models: resolveModels(provider) }, catalog);

  return {
    catalog,
    names,
    supportsMaxOutputTokens: settings.connection.supportsMaxOutputTokens,
    run: responseRunner(settings),
  };
}
