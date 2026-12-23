interface Schema {
  type?: string;
  items?: { type: string };
  properties?: Record<
    string,
    | {
        type: string;
        minimum?: number;
        enum?: string[];
        items?: { type: string };
      }
    | undefined
  >;
}

export interface Trace {
  events: {
    type: string;
    stepId?: number;
    stage?: string;
    name?: string;
    status?: string;
    model?: string;
    verdict?: string;
    targetStepId?: number;
    selected?: string;
    tokens?: number;
    totalTokens?: number;
    durationMs?: number;
  }[];
  finishReason: string;
  actionId?: string;
  actionStatus?: string;
  booking?: {
    tool: string;
    saved: { guests: number; total: number };
    total: number;
    writes: number;
    previous?: number;
    from?: number;
    to?: number;
  };
  args?: Record<string, string | number>;
  result?: unknown;
  answer: string;
  model: ToolDefinition[];
  reviews: {
    state: {
      proposal: {
        name?: string;
        args?: unknown;
        text?: string;
        calls?: { name: string; args: unknown }[];
        answer?: string;
      };
    };
    decision: string;
  }[];
}

export const tabs = ['Model', 'Reviewer', 'Events'] as const;
export type View = (typeof tabs)[number];

function fields(schema: Schema) {
  if (!schema.properties) return schema.items ? schema.items.type + '[]' : (schema.type ?? '—');
  return Object.entries(schema.properties)
    .map(([name, item]) => {
      if (!item) return '';
      const type = item.enum?.join(' | ') ?? (item.items ? item.items.type + '[]' : item.type);
      return (
        name +
        ' · ' +
        type +
        (item.minimum == null || item.minimum === Number.MIN_SAFE_INTEGER ? '' : ' ≥ ' + item.minimum)
      );
    })
    .join(', ');
}

function modelTool(tool: ToolDefinition) {
  const { name, description } = tool;
  const input = fields(tool.inputSchema);
  if (tool.outputSchema) return { name, description, input, output: fields(tool.outputSchema) };
  // TypeScript appends the schema to the description. Keep the original in the JSON view.
  const marker = '\nOutput: ';
  const start = description.lastIndexOf(marker);
  if (start >= 0) {
    try {
      const output = fields(JSON.parse(description.slice(start + marker.length)));
      return { name, description: description.slice(0, start), input, output };
    } catch {
      // A description can also contain a plain-text Output line.
    }
  }
  return { name, description, input, output: '' };
}

export function inspect(trace: Trace, tab: View) {
  const rows: [string, string][] = [];
  let tools: ReturnType<typeof modelTool>[] = [];
  let data: unknown;
  switch (tab) {
    case 'Model': {
      const model = { tools: trace.model, arguments: trace.args, result: trace.result };
      if (trace.booking) {
        const { tool, total, writes } = trace.booking;
        data = {
          ...model,
          ...trace.booking,
          finishReason: trace.finishReason,
          actionStatus: trace.actionStatus,
        };
        rows.push(
          ['Tool', tool],
          ['Arguments', JSON.stringify(trace.args)],
          ['Total', '$' + total],
          ['Finish reason', trace.finishReason],
          ['Writes', String(writes)],
        );
        break;
      }
      data = model;
      tools = trace.model.map(modelTool);
      if (trace.args)
        rows.push(['Arguments', JSON.stringify(trace.args)], ['Tool result', JSON.stringify(trace.result) ?? '—']);
      break;
    }
    case 'Events':
      data = trace.events;
      for (const e of trace.events) {
        const tokens = e.tokens ?? e.totalTokens;
        rows.push([
          (e.stepId ? '#' + e.stepId + ' ' : '') + e.type,
          [
            e.stage,
            e.name,
            e.model,
            e.selected,
            e.targetStepId && '→ #' + e.targetStepId,
            e.verdict,
            e.status,
            tokens != null && tokens + ' tokens',
            e.durationMs != null && e.durationMs.toFixed(1) + ' ms',
          ]
            .filter(Boolean)
            .join(' · '),
        ]);
      }
      break;
    case 'Reviewer':
      data = trace.reviews;
      for (const { state, decision } of trace.reviews) {
        const call =
          state.proposal.calls?.[0] ??
          (state.proposal.name ? { name: state.proposal.name, args: state.proposal.args } : undefined);
        rows.push(
          call
            ? ['Tool call', call.name + '(' + JSON.stringify(call.args) + ')']
            : ['Answer', state.proposal.answer ?? state.proposal.text ?? ''],
          ['Decision', decision],
        );
      }
      break;
  }
  if (!tools.length && !rows.length) rows.push([tab, 'No activity for this run']);
  return { tools, rows, json: JSON.stringify(data, null, 2) };
}

interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Schema;
  outputSchema?: Schema;
}

interface Definition extends ToolDefinition {
  annotations: { readOnlyHint: boolean };
}

export function inspectDefinitions(tools: Definition[]) {
  return {
    tools: tools.map(tool => ({
      name: tool.name,
      description: tool.description,
      input: fields(tool.inputSchema) || 'No arguments',
      output: tool.outputSchema ? fields(tool.outputSchema) : 'Not specified',
      readOnly: tool.annotations.readOnlyHint,
    })),
    json: JSON.stringify(tools, null, 2),
  };
}
