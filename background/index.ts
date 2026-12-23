// =============================================================
// background/index.ts — Service Worker Entry Point
// =============================================================

import { registerActionMode } from './action-mode.ts';
import { registerTabOpeningOrder, RuntimeService, StorageService } from '@platform';
import { registerAutoDedup } from './features/auto-dedup.ts';
import { registerBadge } from './features/badge.ts';
import { registerWindowActions } from './features/window-actions.ts';
import { registerTabSort } from './features/sort-tabs.ts';
import { registerTabActions } from './features/tab-actions.ts';

registerTabOpeningOrder();
registerAutoDedup();
registerWindowActions();
registerTabSort();
registerTabActions();

// ── Onboarding ───────────────────────────────────────────────
RuntimeService.onInstalled((reason) => {
  if (reason === 'install')
    return StorageService.initDefaults().catch((error: unknown) =>
      console.warn('Could not initialize preferences', error),
    );
});

void registerActionMode();
registerBadge();
