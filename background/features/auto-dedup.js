import { duplicateKey, getDuplicateGroups, getDuplicateTabIdsToClose } from '../../core/duplicates.js';
import { hasPendingNavigation } from '../../core/tab-actions.js';
import { getTabOpeningOrder } from '../../platform/chrome/tab-opening-order.js';
import { TabsService } from '../../platform/chrome/tabs.js';
import { closeMatchingTabs } from '../../application/tab-actions.js';
import { getBackgroundPreferences } from '../preferences.js';
import { queueDedup } from '../operations.js';

function enabled(settings) {
  return settings.autoDetect && settings.enabledFeatures.dedup !== false;
}

function warn(error) {
  console.warn('Could not check for duplicate tabs', error);
}

function isProtected(tab) {
  return tab.active || tab.pinned;
}

async function closeDuplicates(triggers) {
  if (!enabled(await getBackgroundPreferences())) return;
  const openedOrder = await getTabOpeningOrder();
  const liveTabs = await TabsService.all();
  const settings = await getBackgroundPreferences();
  if (!enabled(settings)) return;

  // A trigger that closed or navigated must not clean up unrelated, older copies.
  const groups = getDuplicateGroups(liveTabs.filter(tab => !hasPendingNavigation(tab))).filter(group => {
    const key = duplicateKey(group[0]);
    return group.some(tab => triggers.get(tab.id) === key);
  });
  const closeIds = new Set(getDuplicateTabIdsToClose(groups, { keepNewest: settings.keepNewest, openedOrder }));
  await closeMatchingTabs(liveTabs.filter(tab => closeIds.has(tab.id)), { liveTabs, protect: isProtected });
}

export function registerAutoDedup({ batchMs = 100 } = {}) {
  let queued;
  let running = Promise.resolve();

  async function schedule(tab) {
    const key = duplicateKey(tab);
    if (!key) return;
    const settings = await getBackgroundPreferences().catch(warn);
    if (!settings || !enabled(settings)) return;

    if (!queued) {
      // A fixed window avoids starvation on a busy strip. Events during a scan
      // accumulate in the next batch, which waits for the previous removals.
      queued = new Map();
      const ready = new Promise(resolve => setTimeout(resolve, batchMs));
      running = Promise.all([running, ready]).then(() => {
        const triggers = queued;
        queued = undefined;
        return queueDedup(() => closeDuplicates(triggers));
      }).catch(warn);
    }
    queued.set(tab.id, key);
    return running;
  }

  chrome.tabs.onCreated.addListener(schedule);
  chrome.tabs.onUpdated.addListener((_id, changeInfo, tab) => {
    if (changeInfo.status === 'complete') return schedule(tab);
  });
}
