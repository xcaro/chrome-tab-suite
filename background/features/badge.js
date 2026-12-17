// =============================================================
// background/features/badge.js — Duplicate Count Badge
// Shows the number of duplicate tab groups on the extension icon.
// Clears the badge automatically when there are no duplicates.
// =============================================================

import { getBackgroundPreferences } from '../preferences.js';
import { countDuplicateGroups } from '../../core/duplicates.js';
import { TabsService } from '../../platform/chrome/tabs.js';

const BADGE_COLOR = '#E0462A';

// Count URL groups that have 2+ tabs → number of "duplicate groups"
async function updateBadge() {
  try {
    const { enabledFeatures } = await getBackgroundPreferences();
    if (enabledFeatures.badge === false) return;
    const allTabs = await TabsService.all();
    const dupGroups = countDuplicateGroups(allTabs);

    if (dupGroups > 0) {
      await chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR });
      await chrome.action.setBadgeText({ text: String(dupGroups) });
    } else {
      await chrome.action.setBadgeText({ text: '' });
    }
  } catch { /* service worker may have been killed mid-flight */ }
}

// Leading + trailing debounce: fires immediately on the first event, then
// once more after a 300ms quiet period following the last event.
// This keeps the badge responsive for single tab changes while still
// coalescing rapid bulk close/open sequences (e.g. "Close all").
/** @type {number | null} */
let _timer    = null;
let _pending  = false;

function scheduleUpdate() {
  if (!_timer) {
    // Leading edge: fire immediately
    updateBadge();
  } else {
    // Mark that another event arrived while the cooldown is running
    _pending = true;
  }
  if (_timer !== null) clearTimeout(_timer);
  _timer = setTimeout(() => {
    _timer = null;
    if (_pending) {
      _pending = false;
      updateBadge();
    }
  }, 300);
}

/**
 * @param {number} _tabId
 * @param {chrome.tabs.OnUpdatedInfo} changeInfo
 */
function onUpdated(_tabId, changeInfo) {
  if (changeInfo.status === 'complete' || changeInfo.url) scheduleUpdate();
}
function onCreated()  { scheduleUpdate(); }
function onRemoved()  { scheduleUpdate(); }
function onReplaced() { scheduleUpdate(); }

export function registerBadge() {
  chrome.tabs.onUpdated.addListener(onUpdated);
  chrome.tabs.onCreated.addListener(onCreated);
  chrome.tabs.onRemoved.addListener(onRemoved);
  chrome.tabs.onReplaced.addListener(onReplaced);
  updateBadge();
}
