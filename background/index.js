// =============================================================
// background/index.js — Service Worker Entry Point
// =============================================================

import { registerActionMode } from './action-mode.js';
import { registerTabOpeningOrder, RuntimeService, StorageService } from '@platform';
import { registerAutoDedup } from './features/auto-dedup.js';
import { registerBadge } from './features/badge.js';
import { registerWindowActions } from './features/window-actions.js';
import { registerTabSort } from './features/sort-tabs.js';
import { registerTabActions } from './features/tab-actions.js';

registerTabOpeningOrder();
registerAutoDedup();
registerWindowActions();
registerTabSort();
registerTabActions();

// ── Onboarding ───────────────────────────────────────────────
RuntimeService.onInstalled(reason => {
  if (reason === 'install') return StorageService.initDefaults();
});

registerActionMode();
registerBadge();
