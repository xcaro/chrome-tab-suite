import { TabsService } from './tabs.js';

export function hasPendingNavigation(tab) {
  return Boolean(tab.pendingUrl && tab.pendingUrl !== tab.url);
}

export async function closeMatchingTabs(targets, { liveTabs, protect = () => false } = {}) {
  const uniqueTargets = new Map(targets.map(tab => [tab.id, tab]));
  const result = { closed: 0, skipped: 0, failed: 0 };
  if (!uniqueTargets.size) return result;

  const current = new Map((liveTabs ?? await TabsService.all()).map(tab => [tab.id, tab]));
  await Promise.all([...uniqueTargets.values()].map(async target => {
    const tab = current.get(target.id);
    if (!tab || tab.url !== target.url || Boolean(tab.incognito) !== Boolean(target.incognito)
      || hasPendingNavigation(tab) || protect(tab)) {
      result.skipped++;
      return;
    }
    try {
      await TabsService.close(tab.id);
      result.closed++;
    } catch {
      result.failed++;
    }
  }));
  return result;
}
