import type { Preferences, TabEvent } from '@platform/contracts';
import type { Tab } from '@core/types';
import { duplicateKey, getDuplicateGroups, getDuplicateTabIdsToClose } from '@core/duplicates';
import { hasPendingNavigation } from '@core/tab-actions';
import { getTabOpeningOrder, TabsService } from '@platform';
import { closeMatchingTabs } from '@application/tab-actions';
import { getBackgroundPreferences } from '@background/preferences';
import { queueDedup } from '@background/operations';

function enabled(settings: Preferences) {
  return settings.autoDetect && settings.enabledFeatures.dedup !== false;
}

function warn(error: unknown) {
  console.warn('Could not check for duplicate tabs', error);
}

function isProtected(tab: Tab) {
  return tab.active || tab.pinned;
}

async function closeDuplicates(triggers: Map<number, string>) {
  if (!enabled(await getBackgroundPreferences())) return;
  const openedOrder = await getTabOpeningOrder();
  const liveTabs = await TabsService.all();
  const settings = await getBackgroundPreferences();
  if (!enabled(settings)) return;

  // A trigger that closed or navigated must not clean up unrelated, older copies.
  const groups = getDuplicateGroups(liveTabs.filter((tab) => !hasPendingNavigation(tab))).filter((group) => {
    const key = duplicateKey(group[0]);
    return group.some((tab) => triggers.get(tab.id) === key);
  });
  const closeIds = new Set(
    getDuplicateTabIdsToClose(groups, { keepNewest: settings.keepNewest, openedOrder }),
  );
  await closeMatchingTabs(
    liveTabs.filter((tab) => closeIds.has(tab.id)),
    { liveTabs, protect: isProtected },
  );
}

export function registerAutoDedup({ batchMs = 100 } = {}) {
  let queued: Map<number, string> | undefined;
  let running = Promise.resolve();

  async function schedule(tab: TabEvent) {
    const key = duplicateKey(tab);
    if (!key || tab.id === undefined) return;
    const settings = await getBackgroundPreferences().catch(warn);
    if (!settings || !enabled(settings)) return;

    if (!queued) {
      // A fixed window avoids starvation on a busy strip. Events during a scan
      // accumulate in the next batch, which waits for the previous removals.
      const triggers = new Map<number, string>();
      queued = triggers;
      const ready = new Promise((resolve) => setTimeout(resolve, batchMs));
      running = Promise.all([running, ready])
        .then(() => {
          queued = undefined;
          return queueDedup(() => closeDuplicates(triggers));
        })
        .catch(warn);
    }
    queued.set(tab.id, key);
    return running;
  }

  TabsService.watch({
    created: schedule,
    updated(_id, changes, tab) {
      if (changes.status === 'complete') return schedule(tab);
    },
  });
}
