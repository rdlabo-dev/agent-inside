import { policy, policyText } from '../wasm.js';

export type PreviewPair = {
  read: string;
  action: string;
  description: string;
  pairedRead: string;
  pairedAction: string;
};

export function chatPreviews(entries: { name: string; action?: { description: string } | undefined }[]) {
  const core = policy(JSON.stringify(entries.map(({ name, action }) => [name, action?.description])));
  const generated: PreviewPair[] | string = JSON.parse(policyText(core, core.chat_previews()));
  if (typeof generated === 'string') throw new TypeError('Duplicate tool: ' + generated);
  return new Map(generated.map(pair => [pair.action, pair]));
}
