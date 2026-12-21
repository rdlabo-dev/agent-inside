import type { JSONSchema7 } from 'json-schema'
import { serve } from './http.js'
import { handlers } from './tool.js'
import { conversation, type ThreadStorage } from './thread.js'
import type { LanguageModelV4, LanguageModelV4Prompt, JSONValue } from '@ai-sdk/provider'
import type { Read, Access, Action } from './tool.js'

function tokenCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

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
type Controls = { tokenBudget?: number; signal?: AbortSignal; onProgress?: (stage: string) => void }
type RunAccess<C, Options = Controls> = object extends C
  ? [options?: Options & { context?: C }]
  : [options: Options & { context: C }]
export type Result = {
  totalTokens?: number
  threadId?: string
  finishReason:
    'completed' | 'interrupted' | 'thread_conflict' | 'outcome_unknown' | 'error' | 'max_steps' | 'limit'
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
  | { review: string; history: Entry[]; answer: string }
  | { read: Call }
  | { complete: string; status?: Status }
  | { stop: 'error' | 'max_steps' | 'limit' | 'thread_conflict' | 'outcome_unknown' }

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
    controls: Controls = {},
    session?: { open: { tools: string[] }; save: (row: unknown) => Promise<void> },
  ): Promise<Result> {
    let total: number | undefined = 0
    const { tokenBudget, onProgress } = controls
    let { signal } = controls
    if (tokenBudget !== undefined && !tokenCount(tokenBudget))
      throw new TypeError('Invalid token budget')
    const { Turn } = await import('../dist/turn.js')
    const encoder = new TextEncoder()
    const questionBytes = encoder.encode(question).length
    async function generate(options: Parameters<LanguageModelV4['doGenerate']>[0]) {
      signal?.throwIfAborted()
      if (!Turn.allows(questionBytes, encoder.encode(JSON.stringify(options)).length, total, tokenBudget))
        return null
      onProgress?.(options.tools ? 'generate' : 'review')
      signal?.throwIfAborted()
      const result = await model.doGenerate({ ...options, abortSignal: signal })
      const a = result.usage?.inputTokens?.total,
        b = result.usage?.outputTokens?.total
      const next = total !== undefined && tokenCount(a) && tokenCount(b) ? total + a + b : undefined
      total = tokenCount(next) ? next : undefined
      const reason = result.finishReason?.unified
      if (reason && reason !== 'stop' && !(options.tools && reason === 'tool-calls')) return []
      return result.content
    }
    async function loop(): Promise<Result> {
      const turn = new Turn()
      let prepared: Awaited<ReturnType<Action<C>[typeof handlers]['prepare']>> | undefined
      let input: unknown = session?.open ?? null
      try {
        for (;;) {
          signal?.throwIfAborted()
          if (session && JSON.stringify(names(context)) !== JSON.stringify(session.open.tools))
            throw new Error('Access denied')
          const cmd: Command & { prior?: [string, string][]; save?: unknown } = JSON.parse(
            turn.step(JSON.stringify(input)),
          )
          if (cmd.save) await session!.save(cmd.save)
          if ('lookup' in cmd) {
            const lookup = action(cmd.lookup, context).reconcile
            input = await lookup({ context, idempotencyKey: cmd.idempotencyKey })
            continue
          }
          if ('claim' in cmd) {
            // Settle the durable claim even if the client disconnected while saving it.
            input = { saved: true, now: Date.now(), cancelled: signal?.aborted }
            signal = undefined
            continue
          }
          if ('empty' in cmd) return { finishReason: 'completed', text: null }
          if ('interrupt' in cmd) return { finishReason: 'interrupted', text: null, interrupt: cmd.interrupt }
          if ('preview' in cmd) {
            prepared = await action(cmd.preview.name, context).prepare(cmd.preview.args, context)
            input = { terms: prepared.terms, now: Date.now() }
            continue
          }
          if ('execute' in cmd) {
            if (!prepared) throw new Error('Missing preview')
            input = await prepared.commit({
              context,
              expectedVersion: cmd.expectedVersion,
              idempotencyKey: cmd.idempotencyKey,
            })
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
            onProgress?.('read')
            signal?.throwIfAborted()
            const tool = catalog.get(cmd.read.name)!
            if (!('invoke' in tool)) throw new Error('Expected a read')
            input = { result: await tool.invoke(cmd.read.args, context) }
            continue
          }
          if (cmd.history.some(({ call }) => !catalog.get(call.name)?.allowed(context)))
            throw new Error('Access denied')
          if ('review' in cmd) {
            const tool = 'call' in cmd ? catalog.get(cmd.call.name) : undefined
            if ('call' in cmd && !tool?.allowed(context)) throw new Error('Access denied')
            const messages = prompt(cmd.review, question, cmd.history, cmd.prior)
            messages.push({
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: JSON.stringify(
                    'call' in cmd
                      ? { proposal: cmd.call, description: describe(cmd.call.name, tool!) }
                      : { answer: cmd.answer },
                  ),
                },
              ],
            })
            const content = await generate({ prompt: messages })
            if (!content) return { finishReason: 'limit', text: null }
            const verdict = content.filter(part => part.type !== 'reasoning')
            input = verdict.length === 1 && verdict[0].type === 'text' ? verdict[0].text.trim() : null
            continue
          }
          const visible = new Map([...catalog].filter(([, tool]) => tool.allowed(context)))
          const content = await generate({
            prompt: prompt(cmd.generate, question, cmd.history, cmd.prior),
            tools: [...visible].map(([name, tool]) => ({
              type: 'function',
              name,
              description:
                describe(name, tool) +
                (handlers in tool && !actions.has(name)
                  ? ''
                  : '\nOutput: ' + JSON.stringify(tool.outputSchema.toJSONSchema())),
              inputSchema: tool.inputSchema.toJSONSchema({ target: 'draft-7', io: 'input' }) as JSONSchema7,
            })),
          })
          if (!content) return { finishReason: 'limit', text: null }
          const calls = content.filter(p => p.type === 'tool-call')
          input = null
          if (!calls.length)
            input = {
              text: content
                .filter(p => p.type === 'text')
                .map(p => p.text)
                .join(''),
            }
          else if (calls.length === 1 && !calls[0].providerExecuted) {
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
    const result = await loop()
    return total === undefined ? result : { ...result, totalTokens: total }
  }
  function thread(id?: string, signal?: AbortSignal) {
    const row = conversation(storage, id)
    async function request(
      op: string,
      context: C,
      question?: string,
      decision?: Decision,
      controls: Controls = { signal },
    ) {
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
            tools.filter(n => actions.has(n)).map(n => [n, actions.get(n)![handlers].inChat]),
          ),
          now: Date.now(),
          nextId: crypto.randomUUID(),
        }
        const result = await drive(question ?? '', context, controls, { open, save })
        return row.saved ? { ...result, threadId: row.id } : result
      })
    }
    return {
      id: row.id,
      run: (question: string, ...[options]: RunAccess<C>) =>
        request('run', options?.context as C, question, undefined, options),
      resume: (decision: Decision, ...[options]: Access<C>) =>
        request('resume', options?.context as C, undefined, {
          interruptId: decision.interruptId,
          approved: decision.approved,
        }),
      restore: (...[options]: Access<C>) => request('restore', options?.context as C),
    }
  }
  return {
    thread: ({ id }: { id?: string } = {}) => thread(id),
    handle(request: Request, ...[options]: RunAccess<C, Pick<Controls, 'tokenBudget'>>) {
      const context = options?.context as C
      return serve(request, async (input, signal, onProgress) => {
        if (input.threadId && !storage) return { finishReason: 'thread_conflict', text: null }
        if ('question' in input && !storage)
          return drive(input.question, context, { ...options, signal, onProgress })
        const session = thread(input.threadId, signal)
        if ('question' in input)
          return session.run(input.question, {
            context,
            tokenBudget: options?.tokenBudget,
            signal,
            onProgress,
          })
        if ('restore' in input) return session.restore({ context })
        return session.resume(input, { context })
      })
    },
    run: (question: string, ...options: RunAccess<C>) =>
      actions.size
        ? thread().run(question, ...options)
        : drive(question, options[0]?.context as C, options[0]),
  }
}
