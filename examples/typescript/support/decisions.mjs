// Application integrations for dedicated decision endpoints. Plain SDK models
// can be passed directly as decide without any of these helpers.
function count(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function price(value) {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return;
    }
  }
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}

function textOnly(input, signal) {
  signal?.throwIfAborted();
  if (input.media?.length) throw new TypeError('This decision provider requires text input');
  return input;
}

function receipt(model, result, ok, gateway = false) {
  const usage = result?.usage ?? result?.data?.usage ?? {};
  const inputTokens = count(usage.inputTokens ?? usage.input_tokens);
  const outputTokens = count(usage.outputTokens ?? usage.output_tokens);
  const total = count(usage.total_tokens ?? usage.totalTokens);
  const complete =
    inputTokens !== undefined && outputTokens !== undefined && count(inputTokens + outputTokens) !== undefined;
  const valid = ok && (complete || (gateway && total !== undefined));
  return {
    model,
    inputTokens,
    outputTokens,
    tokens: total ?? count((inputTokens ?? 0) + (outputTokens ?? 0)) ?? 0,
    cachedInputTokens: count(
      usage.cachedInputTokens ?? usage.input_tokens_details?.cached_tokens ?? usage.inputTokenDetails?.cacheReadTokens,
    ),
    cost: price(result?.provider_metadata?.gateway?.cost) ?? price(usage.cost),
    answers: valid ? result.answers : undefined,
    ...(!valid && { failure: 'invalid_response' }),
    ...(!complete && total === undefined && { usageStatus: 'unknown' }),
  };
}

export function openRouterJev(decisions, model = 'typesafe/jev-1.14') {
  return async (input, signal) => {
    const request = { decisionsRequest: { ...textOnly(input, signal), model } };
    try {
      const result = await (signal ? decisions.create(request, { signal }) : decisions.create(request));
      return receipt(model, result, true);
    } catch (error) {
      return receipt(model, error, false);
    }
  };
}

export function workersJev(ai, gatewayId) {
  const model = 'typesafe/jev-1.14.0';
  return async (input, signal, timeout = 1800) => {
    const { state, questions } = textOnly(input, signal);
    try {
      const raw = await ai.run(
        model,
        { state, questions },
        {
          gateway: { id: gatewayId, skipCache: true, collectLog: false, requestTimeoutMs: Math.min(timeout, 1800) },
        },
      );
      const body = typeof raw?.json === 'function' ? await raw.json() : raw;
      return receipt(model, body?.result ?? body, raw?.ok !== false && body?.success !== false);
    } catch (error) {
      return receipt(model, error, false);
    }
  };
}

export function vercelDecisions(key) {
  if (!key?.trim()) throw new TypeError('A Vercel AI Gateway API key is required');
  const model = 'typesafe-ai/jev';
  return async (input, signal) => {
    const { state, questions } = textOnly(input, signal);
    const response = await fetch('https://ai-gateway.vercel.sh/v1/decisions', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + key.trim(), 'content-type': 'application/json' },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5000)]) : AbortSignal.timeout(5000),
      body: JSON.stringify({
        model,
        input: JSON.stringify(state),
        questions: Object.entries(questions).map(([name, { instructions, criteria }]) => ({
          name,
          type: 'choice',
          instructions,
          choices: Object.entries(criteria).map(([value, description]) => ({ value, description })),
        })),
      }),
    }).catch(() => undefined);
    if (!response) return;
    const data = await response.json().catch(() => undefined);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return;
    const answers = Object.create(null);
    if (Array.isArray(data.answers))
      for (const answer of data.answers) {
        if (typeof answer?.name !== 'string' || !Object.hasOwn(questions, answer.name)) continue;
        answers[answer.name] = Object.hasOwn(answers, answer.name) ? undefined : answer;
      }
    return receipt(model, { ...data, answers }, response.ok, true);
  };
}
