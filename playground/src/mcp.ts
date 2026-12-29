import { computed, signal } from '@angular/core';
import type { Language } from './toolbar';

interface Step {
  tool: string;
  name: string;
  args: { guests: number };
  status: 'pending' | 'executed' | 'rejected';
  actionId?: string;
  changes?: { guests: { before: number; after: number }; total: { before: number; after: number } };
  saved: { guests: number; total: number };
  calls: number;
  writes: number;
  response?: { isError?: boolean };
}

interface Session {
  start(): Promise<Step>;
  decide(actionId: string, approved: boolean): Promise<Step>;
  close(): void;
}

function pythonMcp(): Session {
  const worker = new Worker('./python/mcp-worker.js', { type: 'module' });
  let cancel: (() => void) | undefined;
  function send(decision?: { actionId: string; approved: boolean }) {
    return new Promise<Step>((resolve, reject) => {
      cancel = () => reject(Error('Python MCP session ended'));
      worker.onerror = cancel;
      worker.onmessage = ({ data }) => (data ? resolve(data) : cancel?.());
      worker.postMessage(decision);
    });
  }
  return {
    start: send,
    decide(actionId, approved) {
      return send({ actionId, approved });
    },
    close() {
      worker.terminate();
      cancel?.();
    },
  };
}

export class McpDemo {
  private session?: Session;
  private generation = 0;
  private timeout?: number;
  readonly busy = signal(false);
  readonly error = signal('');
  readonly step = signal<Step | undefined>(undefined);
  readonly previous = signal<number | undefined>(undefined);
  readonly tab = signal('Tools');
  readonly offer = computed(() => {
    const current = this.step();
    if (!current?.changes) return;
    const { guests, total } = current.changes;
    return {
      saved: current.saved,
      from: guests.before,
      to: guests.after,
      total: total.after,
      previous: this.previous(),
    };
  });
  readonly request = computed(() => {
    const current = this.step();
    if (!current) return '';
    const params = { name: current.name, arguments: current.args };
    return JSON.stringify({ request: { method: 'tools/call', params }, result: current.response }, null, 2);
  });
  readonly host = computed(() => {
    const current = this.step();
    if (!current) return '';
    const { tool, args, status, changes, saved, calls, writes } = current;
    return JSON.stringify({ tool, args, status, changes, saved, calls, writes }, null, 2);
  });

  reset() {
    this.generation++;
    window.clearTimeout(this.timeout);
    this.session?.close();
    this.session = undefined;
    this.busy.set(false);
    this.error.set('');
    this.step.set(undefined);
    this.previous.set(undefined);
    this.tab.set('Tools');
  }

  async start(language: Language) {
    if (this.busy() || this.step()) return;
    const generation = this.generation;
    this.busy.set(true);
    this.error.set('');
    try {
      const session = language === 'py' ? pythonMcp() : (await import('../mcp.js')).mcpSession();
      if (generation !== this.generation) return session.close();
      this.session = session;
      await this.run(session, session.start());
    } catch {
      if (generation !== this.generation) return;
      this.reset();
      this.error.set('Could not start the MCP demo.');
    }
  }

  async decide(actionId: string, approved: boolean) {
    if (!this.session || this.busy() || this.step()?.actionId !== actionId) return;
    this.busy.set(true);
    window.clearTimeout(this.timeout);
    await this.run(this.session, this.session.decide(actionId, approved));
  }

  private async run(session: Session, pending: Promise<Step>) {
    try {
      const next = await pending;
      if (this.session !== session) return;
      this.previous.set(this.step()?.changes?.total.after);
      this.step.set(next);
      this.tab.set('Host');
      this.busy.set(false);
      if (next.status === 'pending') {
        this.timeout = window.setTimeout(() => {
          this.reset();
          this.error.set('Approval expired. Start a new demo.');
        }, 15 * 60_000);
      } else {
        session.close();
        this.session = undefined;
      }
    } catch {
      if (this.session !== session) return;
      this.reset();
      this.error.set('Could not confirm the booking. Start a new demo.');
    }
  }
}
