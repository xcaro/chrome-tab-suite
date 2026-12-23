import type { Recommendation } from '@application/recommend-tabs';
import type { RecommendationsView } from '@platform/contracts';
import type { ReviewRequest } from '@platform/command-types';
import { matchesRecommendation } from '@core/recommendations';
import { parseDomainLevels } from '@core/urls';

// Keep the scan's priority order both within each group and across groups.
export function groupRecommendations(items: readonly Recommendation[], view: RecommendationsView) {
  const groups = new Map<string, [Recommendation, ...Recommendation[]]>();
  for (const item of items) {
    const title = view === 'domain' ? parseDomainLevels(new URL(item.url).hostname).root : item.tier;
    const group = groups.get(title);
    if (group) group.push(item);
    else groups.set(title, [item]);
  }
  return groups;
}

export function reconcileSelection(
  selected: ReadonlyMap<number, Recommendation>,
  items: readonly Recommendation[],
) {
  const visible = new Map(items.map((item) => [item.id, item]));
  return new Map(
    [...selected].filter(([id, item]) => {
      const candidate = visible.get(id);
      return candidate !== undefined && matchesRecommendation(candidate, item);
    }),
  );
}

export function buildConfirmation(
  selected: Iterable<Recommendation>,
  saveFirst: boolean,
  tab: Recommendation | null,
): ReviewRequest & { singleTab: boolean } {
  const targets = tab ? [tab] : [...selected];
  const confirmed = targets.map(({ id, url, reasonCode, cookieStoreId, incognito }) =>
    cookieStoreId === undefined
      ? { id, url, reasonCode }
      : { id, url, reasonCode, cookieStoreId, ...(incognito === undefined ? {} : { incognito }) },
  );
  return { confirmed, saveFirst, singleTab: Boolean(tab) };
}
