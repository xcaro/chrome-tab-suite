import type { Tab, TabTarget, Edge } from './types.d.ts';

export function hasPendingNavigation(tab: Pick<Tab, 'url' | 'pendingUrl' | 'loading'>) {
  return Boolean(tab.loading || (tab.pendingUrl && tab.pendingUrl !== tab.url));
}

// A missing store is normal only when the platform does not use Containers.
export function sameTabContext(
  a: Pick<TabTarget, 'incognito' | 'cookieStoreId'>,
  b: Pick<TabTarget, 'incognito' | 'cookieStoreId'>,
) {
  const store = a.cookieStoreId;
  return (
    Boolean(a.incognito) === Boolean(b.incognito) &&
    store === b.cookieStoreId &&
    (store === undefined || (typeof store === 'string' && store.trim() !== ''))
  );
}

export function planTabEdgeMove(targets: TabTarget[], windowTabs: Tab[], edge: Edge) {
  if (edge !== 'left' && edge !== 'right') throw new Error('Unknown window edge');
  const expected = new Map(targets.map((tab) => [tab.id, tab]));
  const matches = windowTabs
    .filter((tab) => {
      const target = expected.get(tab.id);
      return (
        target &&
        sameTabContext(target, tab) &&
        target.url === tab.url &&
        target.windowId === tab.windowId &&
        tab.canMoveIndividually !== false &&
        !tab.pinned &&
        !hasPendingNavigation(tab)
      );
    })
    .sort((a, b) => a.index - b.index);

  const start =
    edge === 'left' ? windowTabs.filter((tab) => tab.pinned).length : windowTabs.length - matches.length;
  const alreadyAtEdge = matches.every((tab, offset) => tab.index === start + offset);
  return {
    ids: alreadyAtEdge ? [] : matches.map((tab) => tab.id),
    index: edge === 'left' ? start : -1,
    skipped: expected.size - matches.length,
  };
}

// Revalidate reviewed identities before applying the caller’s live protection rules.
export function planTabClosures(
  targets: TabTarget[],
  liveTabs: Tab[],
  protect: (tab: Tab) => boolean = () => false,
) {
  const uniqueTargets = new Map(targets.map((tab) => [tab.id, tab]));
  const current = new Map(liveTabs.map((tab) => [tab.id, tab]));
  const ids = [];

  for (const target of uniqueTargets.values()) {
    const tab = current.get(target.id);
    if (
      tab &&
      tab.url === target.url &&
      sameTabContext(tab, target) &&
      !hasPendingNavigation(tab) &&
      !protect(tab)
    ) {
      ids.push(tab.id);
    }
  }
  return { ids, skipped: uniqueTargets.size - ids.length };
}
