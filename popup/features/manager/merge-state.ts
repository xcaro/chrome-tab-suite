import type { WindowChoice } from '@core/types';

type ReviewedSources = { sources: WindowChoice[]; selected: ReadonlySet<number> };

export function selectMergeWindows(windows: WindowChoice[], id: number, previous?: ReviewedSources) {
  const destination = windows.find((win) => win.id === id);
  if (!destination) return null;
  const sources = windows.filter((win) => win.id !== id && win.incognito === destination.incognito);
  const selected = new Set<number>();
  if (!previous) {
    if (sources.length === 1 && sources[0]) selected.add(sources[0].id);
    return { destination, sources, selected, needsReview: false };
  }

  // Never add a window or a tab that wasn't in the reviewed selection.
  const reviewed = new Map(previous.sources.map((source) => [source.id, source.tabIds]));
  for (const source of sources) {
    if (!previous.selected.has(source.id)) continue;
    const ids = new Set(reviewed.get(source.id));
    if (source.tabIds.every((id) => ids.has(id))) selected.add(source.id);
  }
  return { destination, sources, selected, needsReview: selected.size !== previous.selected.size };
}
