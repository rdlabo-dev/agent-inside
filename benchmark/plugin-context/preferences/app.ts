import screen from './screen.json' with { type: 'json' };
import { orderStatusLabel } from './labels.ts';

const catalogs = new Map(Object.entries(screen.labels));

export function displayLabels(selected: string, rendered: string, share: boolean) {
  if (share && selected === rendered) return catalogs.get(selected);
}

export function orderPlugins(selected: string, rendered: string, share: boolean) {
  const labels = displayLabels(selected, rendered, share);
  return labels ? [orderStatusLabel(screen.question, new Map(Object.entries(labels)))] : [];
}
