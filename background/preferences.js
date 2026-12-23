/** @import { Preferences } from '@platform/contracts' */

import { StorageService } from '@platform';

/** @type {Preferences} */
const defaults = { autoDetect: false, keepNewest: true, enabledFeatures: {} };
/** @type {Partial<Preferences>} */
const changes = {};

// Listen before the first read so a concurrent edit always wins, even on a retry.
/** @type {ReturnType<typeof StorageService.onChanged> | undefined} */
let unsubscribe;

/** @type {Parameters<typeof StorageService.onChanged>[0]} */
function onChanged(updates, area) {
  if (area !== 'local') return;
  for (const key of Object.keys(defaults)) {
    if (key in updates) {
      const fallback = defaults[/** @type {keyof Preferences} */ (key)];
      Object.assign(changes, { [key]: updates[key].newValue ?? fallback });
    }
  }
}

/** @type {Promise<Preferences> | undefined} */
let initialPreferences;

export async function getBackgroundPreferences() {
  unsubscribe ??= StorageService.onChanged(onChanged);
  initialPreferences ??= StorageService.get(defaults).catch(error => {
    initialPreferences = undefined;
    throw error;
  });
  return { ...await initialPreferences, ...changes };
}
