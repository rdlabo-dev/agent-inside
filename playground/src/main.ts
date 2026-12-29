import { McpDemo } from './mcp';
import { Offer } from './offer';
import { Split } from './split';
import { ui } from './ui-language';
import { form, FormField, maxLength, pattern, required } from '@angular/forms/signals';
import {
  Component,
  ElementRef,
  DestroyRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { MatSelectModule } from '@angular/material/select';
import { MatButton } from '@angular/material/button';
import { MatCard } from '@angular/material/card';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { bookingRequest, demos } from '../demos.js';
import { createSession } from '../run.js';
import { Toolbar, type Connection, type Demo, type Language } from './toolbar';
import { pythonSession } from '../python-session.js';
import pythonDefinitions from './python-definitions.json';
import definitions from './definitions.json';
import { inspect, inspectDefinitions, tabs, type Trace, type View } from './trace';
import { files, setupExample, type FileName } from './examples';
import { Code, Copy, Icon } from './ui';

type Entry = { question: string; trace: Trace };
type Turn = { question: string; answer: string; message?: boolean; trace?: Trace };
type Panel = 'code' | 'inspector';

@Component({
  selector: 'app-root',
  imports: [
    Offer,
    Split,
    FormField,
    Toolbar,
    Code,
    Copy,
    Icon,
    MatButton,
    MatCard,
    MatSelectModule,
    MatButtonToggleModule,
  ],
  templateUrl: './playground.html',
  host: { '(window:keydown.escape)': 'expanded.set(null)' },
})
class Playground {
  readonly ui = ui;
  readonly t = ui.text;

  readonly draft = form(signal(''), field => {
    required(field);
    maxLength(field, 1000);
    pattern(field, /\S/);
  });
  private readonly injector = inject(Injector);
  private readonly log = viewChild.required<ElementRef<HTMLElement>>('log');
  readonly language = signal<Language>('ts');
  readonly demoId = signal<Demo>('restaurant');
  readonly demo = computed(() => demos[this.demoId()]);
  readonly connection = signal('Mock model');
  readonly active = computed(() => (this.demoId() === 'walkthrough' ? 'Mock model' : this.connection()));
  private provider?: Connection['provider'];
  private localId = '';
  readonly models = signal<{ slug: string; display_name: string }[]>([]);
  readonly slug = signal('');
  private session?: ReturnType<typeof createSession>;

  changeProvider({ name, provider }: Connection) {
    if (this.localId) {
      void fetch('/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + this.localId } }).catch(() => {});
      this.localId = '';
      this.models.set([]);
    }
    this.provider = provider;
    this.connection.set(name);
    this.clear();
  }
  readonly files = files;
  readonly file = signal<FileName>('tools');
  readonly source = resource({
    params: () => this.demo().source + (this.language() === 'py' ? '.py' : '.js'),
    async loader({ params, abortSignal }) {
      const response = await fetch('./examples/' + params, { signal: abortSignal });
      if (!response.ok) throw Error('Unable to load this example.');
      return response.text();
    },
  });
  readonly code = computed(() => {
    const file = this.file();
    if (file !== 'tools') return setupExample(file, this.language(), this.demoId(), !!this.selected()?.trace.booking);
    return this.source.error() ? undefined : this.source.value();
  });
  readonly turns = signal<Turn[]>([]);
  readonly pending = signal('');
  readonly runs = signal<Entry[]>([]);
  readonly deciding = computed(() => this.runs().at(-1)?.trace.finishReason === 'pending');
  readonly bookingRequest = bookingRequest;
  readonly suggestions = computed(() => {
    if (this.deciding()) return this.demoId() === 'walkthrough' ? ['Decline'] : [];
    const items = this.demo().suggestions;
    return this.demoId() === 'restaurant' &&
      this.active() === 'Mock model' &&
      !this.runs().some(run => run.trace.booking?.writes)
      ? [...items, 'Change booking']
      : items;
  });
  readonly runIndex = signal(-1);
  readonly notice = signal('');
  readonly selected = computed(() => this.runs()[this.runIndex()]);
  readonly tabs = tabs;
  readonly tab = signal<View>('Model');
  readonly mode = signal<'agent' | 'mcp'>('agent');
  readonly mcp = computed(() => this.mode() === 'mcp');
  readonly preview = computed(() =>
    inspectDefinitions((this.language() === 'py' ? pythonDefinitions : definitions)[this.demoId()]),
  );

  readonly booking = new McpDemo();
  readonly stringify = JSON.stringify;
  readonly staticPython = computed(() => this.language() === 'py' && this.demoId() !== 'restaurant');
  readonly mcpJson = computed(() => {
    switch (this.booking.tab()) {
      case 'Host':
        return this.booking.host();
      case 'Request':
        return this.booking.request();
      default:
        return this.preview().json;
    }
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.booking.reset());
  }

  selectFile(file: FileName) {
    this.file.set(file);
    if (file !== 'tools') this.selectMode(file);
  }

  selectMode(mode: 'agent' | 'mcp') {
    this.mode.set(mode);
    if (this.file() !== 'tools') this.file.set(mode);
    if (!this.mcp() && !this.session) this.startChat();
  }

  readonly raw = signal(false);
  readonly expanded = signal<Panel | null>(null);
  readonly detail = computed(() => {
    const tab = this.tab();
    const entry = this.selected();
    return entry && inspect(entry.trace, tab);
  });

  async ngOnInit() {
    const params = new URLSearchParams(location.search);
    if (params.get('sdk') === 'py') this.language.set('py');
    if (params.get('view') === 'mcp') this.mode.set('mcp');
    const demo = params.get('demo');
    if (demo && Object.hasOwn(demos, demo)) this.demoId.set(demo as Demo);
    if (
      location.search === '?connected' &&
      location.hostname === '127.0.0.1' &&
      document.querySelector('meta[name="local-auth"]')
    ) {
      history.replaceState(null, '', '/');
      this.pending.set('Connecting to ChatGPT…');
      try {
        const response = await fetch('/auth/claim', { method: 'POST' });
        if (!response.ok) throw Error();
        const { id, models } = await response.json();
        this.localId = id;
        this.models.set(models);
        this.slug.set(models[0].slug);
        this.connection.set('ChatGPT');
      } catch {
        this.clear();
        this.notice.set('ChatGPT session expired. Sign in again.');
        return;
      } finally {
        this.pending.set('');
      }
    }
    const reapproval = demo === 'restaurant' && params.get('scenario') === 'reapproval';
    this.start(this.demoId(), reapproval ? bookingRequest : undefined);
  }

  changeLanguage(language: Language) {
    this.language.set(language);
    this.start(this.demoId());
  }

  start(id: Demo, initial?: string) {
    this.demoId.set(id);
    this.booking.reset();
    if (!this.mcp()) return this.startChat(initial);
    this.clear();
    if (id === 'restaurant' && initial === bookingRequest) void this.booking.start(this.language());
  }

  private startChat(initial?: string) {
    this.clear();
    if (this.active() === 'Mock model') void this.ask(initial ?? this.demo().question);
  }

  clear() {
    this.turns.set([]);
    this.runs.set([]);
    this.runIndex.set(-1);
    this.notice.set('');
    if (this.mcp()) {
      this.session = undefined;
      return;
    }
    const provider = this.active() === 'Mock model' ? undefined : this.provider;
    const thread = crypto.randomUUID();
    this.session =
      this.active() === 'ChatGPT'
        ? {
            ask: async (question: string) => {
              const response = await fetch('/ask', {
                method: 'POST',
                headers: { Authorization: 'Bearer ' + this.localId, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  demo: this.demoId(),
                  language: this.language(),
                  slug: this.slug(),
                  thread,
                  question,
                }),
              });
              if (!response.ok) throw Error();
              return response.json();
            },
          }
        : this.language() === 'py'
          ? pythonSession(this.demoId(), provider)
          : createSession(this.demoId(), provider);
  }

  expand(panel: Panel) {
    this.expanded.update(current => (current === panel ? null : panel));
  }

  async ask(value: string, actionId?: string) {
    if (!this.session) return;
    const question = value.trim();
    this.pending.set(question);
    this.runIndex.set(-1);
    this.notice.set('');
    let turn: Turn;
    try {
      const trace = await this.session.ask(question, actionId);
      if (trace) {
        this.runs.update(runs => [...runs, { question, trace }]);
        this.runIndex.set(this.runs().length - 1);
        turn = {
          question,
          trace,
          answer: trace.answer,
          message: !!trace.booking || trace.answer === 'Run failed. Check your key, provider access and usage limits.',
        };
      } else {
        this.notice.set('No tool called for this message.');
        turn = { question, answer: this.demo().hint, message: true };
      }
    } catch {
      const answer = 'Run failed. Check provider settings or start a new conversation.';
      this.notice.set(answer);
      turn = { question, answer, message: true };
    }
    this.turns.update(turns => [...turns, turn]);
    this.pending.set('');
    afterNextRender(
      () => {
        const log = this.log().nativeElement;
        log.scrollTop = log.scrollHeight;
      },
      { injector: this.injector },
    );
  }
}

bootstrapApplication(Playground).catch(console.error);
