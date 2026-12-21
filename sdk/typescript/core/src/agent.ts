import type { z } from 'zod'
import type { LanguageModelV4 } from '@ai-sdk/provider'
import { modelRequest, modelResponse, type Call, type Inference } from './provider.js'
import { serve } from './http.js'
import { handlers } from './tool.js'
import { conversation, type ThreadStorage } from './thread.js'
import type { Read, Access, Action } from './tool.js'

function tokenCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function addUsage(
  total: number | undefined,
  usage: Awaited<ReturnType<LanguageModelV4['doGenerate']>>['usage'],
) {
  const incoming = usage?.inputTokens?.total
  const outgoing = usage?.outputTokens?.total
  if (total === undefined || !tokenCount(incoming) || !tokenCount(outgoing)) return undefined
  const next = total + incoming + outgoing
  return tokenCount(next) ? next : undefined
}

export type Interrupt = {
  interruptId: string
  expiresAt: number
  summary: string
  changes: Record<string, unknown>
  warnings?: string[]
}
type Status = 'completed' | 'declined' | 'not_executed'
type Decision = { interruptId: string; approved: boolean }
type Controls<O extends z.ZodObject = z.ZodObject> = {
  images?: readonly { mediaType: string; data: Uint8Array }[]
  output?: O
  tokenBudget?: number
  signal?: AbortSignal
  onProgress?: (stage: string) => void
}
type RunAccess<C, Options = Controls> = object extends C
  ? [options?: Options & { context?: C }]
  : [options: Options & { context: C }]
export type Result<T = unknown> = {
  output?: T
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
  | Inference
  | { read: Call }
  | { complete: string; status?: Status }
  | { stop: 'error' | 'max_steps' | 'limit' | 'thread_conflict' | 'outcome_unknown' }

type AgentOptions<C extends object> = {
  version?: string
  storage?: ThreadStorage
  model: LanguageModelV4
  tools?: Record<string, Read<C> | Action<C>>
}

export function createAgent<C extends object = object>(options: AgentOptions<C>) {
  const { thread, handle, run } = runtime(options)
  return { thread, handle, run }
}

export function createProposals<C extends object>(options: Required<Omit<AgentOptions<C>, 'model'>>) {
  return runtime(options).propose
}

function runtime<C extends object>({ model, tools = {}, storage, version }: Partial<AgentOptions<C>>) {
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
  const names = (context: C) => [...catalog].filter(([, t]) => t.allowed(context)).map(([n]) => n)
  async function drive(
    question: string,
    context: C,
    controls: Controls = {},
    session?: { open: { tools: string[] }; save: (row: unknown) => Promise<void> },
  ): Promise<Result> {
    let total: number | undefined = 0
    const { tokenBudget, onProgress } = controls
    let { signal } = controls
    if (tokenBudget !== undefined && !tokenCount(tokenBudget)) throw new TypeError('Invalid token budget')
    const { Turn } = await import('../dist/turn.js')
    let imageBytes = 0
    const images = controls.images
    for (const { mediaType, data } of images ?? []) {
      if (
        !(data instanceof Uint8Array) ||
        !Turn.image(mediaType, data.byteLength, (imageBytes += data.byteLength), images!.length)
      )
        throw new TypeError('Invalid or oversized image')
    }
    const parts = images?.map(({ mediaType, data }) => ({
      type: 'file' as const,
      mediaType,
      data: { type: 'data' as const, data: new Uint8Array(data) },
    }))
    let output: unknown
    const encoder = new TextEncoder()
    const questionBytes = encoder.encode(question).length
    async function loop(): Promise<Result> {
      const turn = new Turn()
      let prepared: Awaited<ReturnType<Action<C>[typeof handlers]['prepare']>> | undefined
      let input: unknown = session?.open ?? null
      try {
        for (;;) {
          signal?.throwIfAborted()
          if (session && JSON.stringify(names(context)) !== JSON.stringify(session.open.tools))
            throw new Error('Access denied')
          const cmd: Command & { save?: unknown } = JSON.parse(turn.step(JSON.stringify(input)))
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
              ...(output !== undefined && { output }),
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
          if ('call' in cmd && !catalog.get(cmd.call.name)?.allowed(context)) throw new Error('Access denied')
          const visible =
            'generate' in cmd ? new Map([...catalog].filter(([, tool]) => tool.allowed(context))) : catalog
          const options = modelRequest(cmd, question, visible, actions, controls.output)
          signal?.throwIfAborted()
          const bytes = encoder.encode(JSON.stringify(options)).length
          if (!Turn.allows(questionBytes, bytes, total, tokenBudget))
            return { finishReason: 'limit', text: null }
          if (parts?.length) {
            const user = options.prompt[1 + 2 * (cmd.prior?.length ?? 0)]
            if (user.role !== 'user') throw new TypeError('Missing question')
            user.content.push(...structuredClone(parts))
          }
          onProgress?.('generate' in cmd ? 'generate' : 'review')
          signal?.throwIfAborted()
          if (!model) throw new Error('Unexpected inference')
          const result = await model.doGenerate({ ...options, abortSignal: signal })
          total = addUsage(total, result.usage)
          if (
            images?.length &&
            result.warnings?.some(w => w.type === 'unsupported' && /image|file/i.test(w.feature))
          )
            return { finishReason: 'error', text: null }
          const response = modelResponse(cmd, result, visible)
          if (controls.output && 'generate' in cmd && !response) return { finishReason: 'error', text: null }
          if (
            controls.output &&
            response &&
            typeof response === 'object' &&
            typeof response.text === 'string'
          ) {
            try {
              output = controls.output.parse(JSON.parse(response.text))
              response.text = JSON.stringify(output)
            } catch {
              return { finishReason: 'error', text: null }
            }
          }
          input = response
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
      proposal?: { name: string; args: unknown },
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
          proposal,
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
    const propose = (name: string, args: unknown, context: C) =>
      request('propose', context, undefined, undefined, { signal }, { name, args })
    const session = {
      id: row.id,
      run: <O extends z.ZodObject = z.ZodObject>(question: string, ...[options]: RunAccess<C, Controls<O>>) =>
        request('run', options?.context as C, question, undefined, options) as Promise<Result<z.output<O>>>,
      resume: (decision: Decision, ...[options]: Access<C>) =>
        request('resume', options?.context as C, undefined, {
          interruptId: decision.interruptId,
          approved: decision.approved,
        }),
      restore: (...[options]: Access<C>) => request('restore', options?.context as C),
    }
    return { session, propose }
  }
  return {
    propose: async (
      name: string,
      args: unknown,
      context: C,
      approve: (offer: Interrupt & { threadId: string; context: C }) => Promise<boolean>,
      signal: AbortSignal,
    ) => {
      const { session, propose } = thread(undefined, signal)
      const offer = await propose(name, args, context)
      if (!offer.interrupt) return offer
      const interruptId = offer.interrupt.interruptId
      const approved = await approve({ ...offer.interrupt, threadId: session.id, context })
      if (typeof approved !== 'boolean') throw new TypeError('Expected a host decision')
      return session.resume({ interruptId, approved }, { context })
    },
    thread: ({ id }: { id?: string } = {}) => thread(id).session,
    handle(request: Request, ...[options]: RunAccess<C, Pick<Controls, 'tokenBudget'>>) {
      const context = options?.context as C
      return serve(request, async (input, signal, onProgress) => {
        if (input.threadId && !storage) return { finishReason: 'thread_conflict', text: null }
        if ('question' in input && !storage)
          return drive(input.question, context, { ...options, signal, onProgress })
        const { session } = thread(input.threadId, signal)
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
    run: <O extends z.ZodObject = z.ZodObject>(question: string, ...options: RunAccess<C, Controls<O>>) =>
      (actions.size
        ? thread().session.run(question, ...options)
        : drive(question, options[0]?.context as C, options[0])) as Promise<Result<z.output<O>>>,
  }
}
