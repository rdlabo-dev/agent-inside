import { ui } from './ui-language';
import { form, FormField, pattern, required } from '@angular/forms/signals';
import {
  ChangeDetectorRef,
  output,
  viewChild,
  ElementRef,
  Component,
  DestroyRef,
  inject,
  input,
  model,
  signal,
} from '@angular/core';
import { MatSelectModule } from '@angular/material/select';
import { chromeAI } from '@agent-inside/core/chrome';
import { connect } from '../run.js';
import { demos } from '../demos.js';
import { Icon } from './ui';

export type Connection = { name: string; provider?: Awaited<ReturnType<typeof connect | typeof chromeAI>> };
export type Language = 'ts' | 'py';
export type Demo = keyof typeof demos;

@Component({
  selector: 'app-toolbar',
  imports: [FormField, MatSelectModule, Icon],
  templateUrl: './toolbar.html',
})
export class Toolbar {
  private readonly changes = inject(ChangeDetectorRef);
  readonly ui = ui;
  readonly t = ui.text;

  readonly secret = form(signal(''), field => {
    required(field);
    pattern(field, /\S/);
  });
  readonly mcp = input.required<boolean>();
  readonly active = input.required<string>();
  readonly changeProvider = output<Connection>();
  readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  readonly selection = signal('');
  readonly error = signal('');
  readonly connecting = signal(false);
  readonly local = location.hostname === '127.0.0.1' && !!document.querySelector('meta[name="local-auth"]');

  choose(name: string) {
    if (name === 'Mock model') return this.changeProvider.emit({ name });
    this.selection.set(name);
    this.error.set('');
    // Give the browser the selected provider’s controls before it moves focus.
    this.changes.detectChanges();
    this.dialog().nativeElement.showModal();
  }

  private download?: AbortController;

  cancel() {
    this.download?.abort();
    this.dialog().nativeElement.close();
  }

  async useModel() {
    const name = this.selection();
    this.connecting.set(true);
    try {
      this.download = name === 'Chrome AI' ? new AbortController() : undefined;
      const pending = this.download ? chromeAI(this.download.signal) : connect(name, this.secret().value());
      this.secret().reset('');
      const provider = await pending;
      if (!this.download?.signal.aborted) this.changeProvider.emit({ name, provider });
      this.dialog().nativeElement.close();
    } catch {
      this.error.set(
        this.download
          ? 'Chrome AI is unavailable. Check device support and model download settings.'
          : 'Could not configure provider. Check your key and try again.',
      );
    } finally {
      this.download = undefined;
      this.connecting.set(false);
    }
  }

  readonly language = model.required<Language>();
  readonly demo = model.required<Demo>();
  readonly busy = input.required<boolean>();
  readonly options = Object.keys(demos) as Demo[];
  private readonly media = matchMedia('(prefers-color-scheme: dark)');
  readonly dark = signal(this.media.matches);

  private readonly sync = () => this.dark.set(this.media.matches);

  constructor() {
    this.media.addEventListener('change', this.sync);
    inject(DestroyRef).onDestroy(() => {
      this.download?.abort();
      this.media.removeEventListener('change', this.sync);
      document.documentElement.style.removeProperty('color-scheme');
    });
  }

  toggle() {
    this.media.removeEventListener('change', this.sync);
    this.dark.update(value => !value);
    document.documentElement.style.colorScheme = this.dark() ? 'dark' : 'light';
  }
}
