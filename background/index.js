// =============================================================
// background/index.js — Service Worker Entry Point
// =============================================================

import { registerActionMode } from './action-mode.js';
import { StorageService } from '../platform/chrome/storage.js';
import { registerAutoDedup } from './features/auto-dedup.js';
import { registerBadge } from './features/badge.js';

registerAutoDedup();
registerBadge();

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
