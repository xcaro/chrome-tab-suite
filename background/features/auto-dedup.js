import { duplicateKey, getDuplicateTabIdsToClose } from '../../core/duplicates.js';
import { hasPendingNavigation } from '../../core/tab-actions.js';
import { getTabOpeningOrder } from '../../platform/chrome/tab-opening-order.js';
import { closeMatchingTabs, TabsService } from '../../platform/chrome/tabs.js';
import { getBackgroundPreferences } from '../preferences.js';

const pendingByKey = new Map();

function isProtected(tab) {
  return tab.active || tab.pinned;
}

async function closeDuplicates(trigger, key) {
  const settings = await getBackgroundPreferences();
  if (!settings.autoDetect || settings.enabledFeatures.dedup === false) return;

  const openedOrder = await getTabOpeningOrder();
  const liveTabs = await TabsService.all();
  const group = liveTabs.filter(tab => duplicateKey(tab) === key && !hasPendingNavigation(tab));
  if (group.length < 2 || !group.some(tab => tab.id === trigger.id)) return;

  const currentSettings = await getBackgroundPreferences();
  if (!currentSettings.autoDetect || currentSettings.enabledFeatures.dedup === false) return;
  const closeIds = new Set(getDuplicateTabIdsToClose([group], { keepNewest: currentSettings.keepNewest, openedOrder }));
  await closeMatchingTabs(group.filter(tab => closeIds.has(tab.id)), { liveTabs, protect: isProtected });
}

function schedule(tab) {
  const key = duplicateKey(tab);
  if (!key) return;
  const work = (pendingByKey.get(key) ?? Promise.resolve())
    .then(() => closeDuplicates(tab, key))
    .catch(error => console.warn('Could not check for duplicate tabs', error));
  pendingByKey.set(key, work);
  return work.finally(() => {
    if (pendingByKey.get(key) === work) pendingByKey.delete(key);
  });
}

export function registerAutoDedup() {
  chrome.tabs.onCreated.addListener(schedule);
  chrome.tabs.onUpdated.addListener((_id, changeInfo, tab) => {
    if (changeInfo.status === 'complete') return schedule(tab);
  });
}
