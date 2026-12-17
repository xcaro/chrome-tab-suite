// =============================================================
// background/index.js — Service Worker Entry Point
// =============================================================

import { registerActionMode } from './action-mode.js';
import { StorageService } from '../platform/chrome/storage.js';
import { registerTabOpeningOrder } from '../platform/chrome/tab-opening-order.js';
import { registerAutoDedup } from './features/auto-dedup.js';
import { registerBadge } from './features/badge.js';
import { registerWindowActions } from './features/window-actions.js';
import { registerTabSort } from './features/sort-tabs.js';
import { registerTabActions } from './features/tab-actions.js';

registerTabOpeningOrder();
registerAutoDedup();
registerBadge();
registerWindowActions();
registerTabSort();
registerTabActions();

registerActionMode();

// ── Onboarding ───────────────────────────────────────────────
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== 'install') return;
  await StorageService.initDefaults({
    autoDetect:      false,
    enabledFeatures: {},
  });
  // Default uiMode to sidepanel on fresh install
  await StorageService.setUiMode('sidepanel');
});
