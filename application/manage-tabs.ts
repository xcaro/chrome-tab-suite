import type { TabTarget, Edge } from '@core/types';
import { hasPendingNavigation, planTabEdgeMove, sameTabContext } from '@core/tab-actions';
import { TabsService, WindowsService } from '@platform';
import { appendTabs, closeMatchingTabs } from './tab-actions.ts';

export function closeManagerGroup(tabs: TabTarget[], selectedWindowIds: Iterable<number>) {
  // Capture the filter at click time. Refreshes can change it during tabs.query().
  const scope = new Set(selectedWindowIds);
  return closeMatchingTabs(tabs, {
    protect: (tab) => scope.size > 0 && !scope.has(tab.windowId),
  });
}

export async function moveTabsToWindowEdge(targets: TabTarget[], windowId: number, edge: Edge) {
  const liveTabs = await TabsService.inWindow(windowId);
  const { ids, index, skipped } = planTabEdgeMove(targets, liveTabs, edge);
  if (!ids.length) return { moved: 0, skipped, failed: 0 };

  const moved = await TabsService.moveWithinWindow(ids, index);
  // A bulk append can report the last index for each tab as it is moved.
  const start = index === -1 ? liveTabs.length - ids.length : index;
  const count = moved.filter(
    (tab) => tab.windowId === windowId && tab.index >= start && tab.index < start + ids.length,
  ).length;
  return { moved: count, skipped, failed: ids.length - count };
}

// Recheck the reviewed pages and keep private and regular tabs in separate windows.
export async function moveTabsToNewWindow(tabs: TabTarget[], onWindowCreated?: (windowId: number) => void) {
  const current = new Map((await TabsService.all()).map((tab) => [tab.id, tab]));
  const matches = tabs
    .map((tab) => {
      const live = current.get(tab.id);
      if (
        !live ||
        live.canMoveIndividually === false ||
        !sameTabContext(live, tab) ||
        live.url !== tab.url ||
        live.windowId !== tab.windowId ||
        hasPendingNavigation(live)
      )
        return null;
      return live;
    })
    .filter((tab) => tab !== null)
    .sort((a, b) => a.windowId - b.windowId || a.index - b.index);
  const result = { moved: 0, skipped: tabs.length - matches.length, failed: 0 };
  if (!matches[0]) return result;

  const incognito = Boolean(matches[0].incognito);
  const compatible = matches.filter((tab) => Boolean(tab.incognito) === incognito);
  result.skipped += matches.length - compatible.length;
  // Chrome keeps pinned tabs on the left. Sort by recency within each section.
  compatible.sort(
    (a, b) =>
      Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || (a.lastAccessed ?? 0) - (b.lastAccessed ?? 0),
  );
  const [first, ...rest] = compatible;
  if (!first) return result;
  let targetWindowId;
  try {
    targetWindowId = await WindowsService.createWithTab(first);
  } catch {
    result.failed = compatible.length;
    return result;
  }
  result.moved++;
  onWindowCreated?.(targetWindowId);
  await appendTabs(rest, targetWindowId, result, { matchUrl: true });
  return result;
}
