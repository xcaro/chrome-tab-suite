// =============================================================
// background/features/badge.ts — Duplicate Count Badge
// Shows the number of duplicate tab groups on the extension icon.
// Clears the badge automatically when there are no duplicates.
// =============================================================

import { ActionService, TabsService } from '@platform';
import { getBackgroundPreferences } from '@background/preferences';
import { countDuplicateGroups } from '@core/duplicates';

const BADGE_COLOR = '#E0462A';

// Count URL groups that have 2+ tabs → number of "duplicate groups"
async function updateBadge() {
  try {
    const { enabledFeatures } = await getBackgroundPreferences();
    if (enabledFeatures.badge === false) return;
    const allTabs = await TabsService.all();
    const dupGroups = countDuplicateGroups(allTabs);

    if (dupGroups > 0) {
      await ActionService.setBadge(String(dupGroups), BADGE_COLOR);
    } else {
      await ActionService.setBadge('');
    }
  } catch {
    /* service worker may have been killed mid-flight */
  }
}

// Leading + trailing debounce: fires immediately on the first event, then
// once more after a 300ms quiet period following the last event.
// This keeps the badge responsive for single tab changes while still
// coalescing rapid bulk close/open sequences (e.g. "Close all").
let _timer: ReturnType<typeof setTimeout> | null = null;
let _pending = false;

function scheduleUpdate() {
  if (!_timer) {
    // Leading edge: fire immediately
    void updateBadge();
  } else {
    // Mark that another event arrived while the cooldown is running
    _pending = true;
  }
  if (_timer !== null) clearTimeout(_timer);
  _timer = setTimeout(() => {
    _timer = null;
    if (_pending) {
      _pending = false;
      void updateBadge();
    }
  }, 300);
}

export function registerBadge() {
  TabsService.watch({
    created: scheduleUpdate,
    removed: scheduleUpdate,
    replaced: scheduleUpdate,
    updated(_id, changes) {
      if (changes.status === 'complete' || changes.url) scheduleUpdate();
    },
  });
  void updateBadge();
}
