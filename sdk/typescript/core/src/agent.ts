import { handlers } from './tool.js'
import { conversation, type ThreadStorage } from './thread.js'
import type { LanguageModelV4, LanguageModelV4Prompt, JSONValue } from '@ai-sdk/provider'
import type { Read, Access, Action } from './tool.js'

type Call = { name: string; args: Record<string, JSONValue> }
type Entry = { call: Call; result: JSONValue }
export type Interrupt = {
  interruptId: string
  expiresAt: number
  summary: string
  changes: Record<string, unknown>
  warnings?: string[]
}
type Status = 'completed' | 'declined' | 'not_executed'
type Decision = { interruptId: string; approved: boolean }
export type Result = {
  threadId?: string
  finishReason: 'completed' | 'interrupted' | 'thread_conflict' | 'outcome_unknown' | 'error' | 'max_steps'
  text: string | null
  interrupt?: Interrupt
  actionStatus?: Status
}
type Command =
  | { preview: Call }
  | { lookup: string; idempotencyKey: string }
  | { claim: true }
  | { execute: Call; expectedVersion: string; idempotencyKey: string }
  | { interrupt: Interrupt }
  | { empty: true }
  | { generate: string; history: Entry[] }
  | { review: string; history: Entry[]; call: Call }
  | { read: Call }
  | { complete: string; status?: Status }
  | { stop: 'error' | 'max_steps' | 'thread_conflict' | 'outcome_unknown' }

function prompt(system: string, question: string, history: Entry[], prior: [string, string][] = []) {
  const messages: LanguageModelV4Prompt = [{ role: 'system', content: system }]
  for (const [user, assistant] of prior) {
    messages.push(
      { role: 'user', content: [{ type: 'text', text: user }] },
      { role: 'assistant', content: [{ type: 'text', text: assistant }] },
    )
  }
  messages.push({ role: 'user', content: [{ type: 'text', text: question }] })
  for (const [index, { call, result }] of history.entries()) {
    const ref = { toolCallId: 'read' + index, toolName: call.name }
    messages.push(
      { role: 'assistant', content: [{ type: 'tool-call', ...ref, input: call.args }] },
      { role: 'tool', content: [{ type: 'tool-result', ...ref, output: { type: 'json', value: result } }] },
    )
  }
  return messages
}

export function createAgent<C extends object = object>({
  model,
  tools = {},
  storage,
  version,
}: {
  version?: string
  storage?: ThreadStorage
  model: LanguageModelV4
  tools?: Record<string, Read<C> | Action<C>>
}) {
  const catalog = new Map(Object.entries(tools))
  const actions = new Map<string, Action<C>>()
  for (const [name, tool] of Object.entries(tools)) {
    if (!(handlers in tool)) continue
    if (!storage || !version?.trim()) throw new TypeError('Actions need storage and a version')
    actions.set(name, tool)
    if (tool[handlers].inChat) {
      const alias = 'preview_' + name
      if (catalog.has(alias)) throw new TypeError('Duplicate tool name')
      catalog.set(alias, tool)
    }
  }
  function action(name: string, context: C) {
    const tool = actions.get(name)
    if (!tool?.allowed(context)) throw new Error('Access denied')
    return tool[handlers]
  }
  const describe = (name: string, tool: Read<C> | Action<C>) => {
    if (handlers in tool)
      return actions.has(name)
        ? 'Request a change requiring approval: ' + tool.description
        : 'Estimate only, without changing anything: ' +
            tool.description +
            '; returns summary, changes and optional warnings'
    return tool.description
  }
  const names = (context: C) =>
    [...catalog]
      .filter(([, t]) => t.allowed(context))
      .map(([n]) => n)
      .sort()
  async function drive(
    question: string,
    context: C,
    session?: { open: { tools: string[] }; save: (row: unknown) => Promise<void> },
  ): Promise<Result> {
    const { Turn } = await import('../dist/turn.js')
    const turn = new Turn()
    let input: unknown = session?.open ?? null
    try {
      for (;;) {
        if (session && JSON.stringify(names(context)) !== JSON.stringify(session.open.tools))
          throw new Error('Access denied')
        const cmd: Command & { prior?: [string, string][]; save?: unknown } = JSON.parse(
          turn.step(JSON.stringify(input)),
        )
        if (cmd.save) await session!.save(cmd.save)
        if ('lookup' in cmd) {
          const lookup = action(cmd.lookup, context).reconcile
          input = { status: (await lookup?.({ context, idempotencyKey: cmd.idempotencyKey })) ?? 'unknown' }
          continue
        }
        if ('claim' in cmd) {
          input = { saved: true, now: Date.now() }
          continue
        }
        if ('empty' in cmd) return { finishReason: 'completed', text: null }
        if ('interrupt' in cmd) return { finishReason: 'interrupted', text: null, interrupt: cmd.interrupt }
        if ('preview' in cmd) {
          const terms = await action(cmd.preview.name, context).preview(cmd.preview.args, context)
          input = { terms, now: Date.now() }
          continue
        }
        if ('execute' in cmd) {
          const status = await action(cmd.execute.name, context).commit(cmd.execute.args, {
            context,
            expectedVersion: cmd.expectedVersion,
            idempotencyKey: cmd.idempotencyKey,
          })
          input = { status }
          continue
        }
        if ('complete' in cmd)
          return {
            finishReason: 'completed',
            text: cmd.complete,
            ...(cmd.status && { actionStatus: cmd.status }),
          }
        if ('stop' in cmd) return { finishReason: cmd.stop, text: null }
        if ('read' in cmd) {
          const tool = catalog.get(cmd.read.name)!
          if (!('invoke' in tool)) throw new Error('Expected a read')
          input = { result: await tool.invoke(cmd.read.args, context) }
          continue
        }
        if (cmd.history.some(({ call }) => !catalog.get(call.name)?.allowed(context)))
          throw new Error('Access denied')
        if ('review' in cmd) {
          const tool = catalog.get(cmd.call.name)!
          if (!tool.allowed(context)) throw new Error('Access denied')
          const messages = prompt(cmd.review, question, cmd.history, cmd.prior)
          messages.push({
            role: 'user',
            content: [
              {
                type: 'text',
                text: JSON.stringify({ proposal: cmd.call, description: describe(cmd.call.name, tool) }),
              },
            ],
          })
          const { content } = await model.doGenerate({ prompt: messages })
          input = content.length === 1 && content[0].type === 'text' ? content[0].text.trim() : null
          continue
        }
        const visible = new Map([...catalog].filter(([, tool]) => tool.allowed(context)))
        const { content } = await model.doGenerate({
          prompt: prompt(cmd.generate, question, cmd.history, cmd.prior),
          tools: [...visible].map(([name, tool]) => ({
            type: 'function',
            name,
            description:
              describe(name, tool) +
              (handlers in tool && !actions.has(name)
                ? ''
                : '\nOutput: ' + JSON.stringify(tool.outputSchema.toJSONSchema())),
            inputSchema: tool.inputSchema.toJSONSchema(),
          })),
        })
        const calls = content.filter((p) => p.type === 'tool-call')
        input = null
        if (!calls.length)
          input = {
            text: content
              .filter((p) => p.type === 'text')
              .map((p) => p.text)
              .join(''),
          }
        else if (calls.length === 1) {
          const { toolName: name, input: raw } = calls[0]
          let args: unknown
          try {
            args = JSON.parse(raw)
          } catch {
            continue
          }
          if (visible.get(name)?.inputSchema.safeParse(args).success) input = { calls: [{ name, args }] }
        }
      }
    } finally {
      turn.free()
    }
  }
  function thread({ id }: { id?: string } = {}) {
    const row = conversation(storage, id)
    async function request(op: string, context: C, question?: string, decision?: Decision) {
      return row.locked(async (saved, fresh, save) => {
        const tools = names(context)
        const open = {
          id: row.id,
          saved,
          fresh,
          op,
          question,
          decision,
          tools,
          version,
          actions: Object.fromEntries(
            tools.filter((n) => actions.has(n)).map((n) => [n, actions.get(n)![handlers].inChat]),
          ),
          now: Date.now(),
          nextId: crypto.randomUUID(),
        }
        return { ...(await drive(question ?? '', context, { open, save })), threadId: row.id }
      })
    }
    return {
      id: row.id,
      run: (question: string, ...[options]: Access<C>) => request('run', options?.context as C, question),
      resume: (decision: Decision, ...[options]: Access<C>) =>
        request('resume', options?.context as C, undefined, {
          interruptId: decision.interruptId,
          approved: decision.approved,
        }),
      async restore(...[options]: Access<C>) {
        const result = await request('restore', options?.context as C)
        return (
          result.interrupt ??
          result.actionStatus ??
          (result.finishReason === 'outcome_unknown' ? 'outcome_unknown' : undefined)
        )
      },
    }
  }
  return {
    thread,
    run: (question: string, ...options: Access<C>) =>
      actions.size ? thread().run(question, ...options) : drive(question, options[0]?.context as C),
  }
}
