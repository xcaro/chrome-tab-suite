/** @import { Preferences } from '../../platform/chrome/storage.js' */
/** @import { Tab } from '../../core/types.js' */

import { duplicateKey, getDuplicateGroups, getDuplicateTabIdsToClose } from '../../core/duplicates.js';
import { hasPendingNavigation } from '../../core/tab-actions.js';
import { getTabOpeningOrder } from '../../platform/chrome/tab-opening-order.js';
import { TabsService } from '../../platform/chrome/tabs.js';
import { closeMatchingTabs } from '../../application/tab-actions.js';
import { getBackgroundPreferences } from '../preferences.js';
import { queueDedup } from '../operations.js';

/** @param {Preferences} settings */
function enabled(settings) {
  return settings.autoDetect && settings.enabledFeatures.dedup !== false;
}

/** @param {unknown} error */
function warn(error) {
  console.warn('Could not check for duplicate tabs', error);
}

/** @param {Tab} tab */
function isProtected(tab) {
  return tab.active || tab.pinned;
}

/** @param {Map<number, string>} triggers */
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
  /** @type {Map<number, string> | undefined} */
  let queued;
  let running = Promise.resolve();

  /** @param {chrome.tabs.Tab} tab */
  async function schedule(tab) {
    const key = duplicateKey(tab);
    if (!key || tab.id === undefined) return;
    const settings = await getBackgroundPreferences().catch(warn);
    if (!settings || !enabled(settings)) return;

    if (!queued) {
      // A fixed window avoids starvation on a busy strip. Events during a scan
      // accumulate in the next batch, which waits for the previous removals.
      /** @type {Map<number, string>} */
      const triggers = new Map();
      queued = triggers;
      const ready = new Promise(resolve => setTimeout(resolve, batchMs));
      running = Promise.all([running, ready]).then(() => {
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
