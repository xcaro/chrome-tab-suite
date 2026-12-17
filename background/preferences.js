/** @import { Preferences } from '../platform/chrome/storage.js' */

import { StorageService } from '../platform/chrome/storage.js';

/** @type {Preferences} */
const defaults = { autoDetect: false, keepNewest: true, enabledFeatures: {} };
/** @type {Partial<Preferences>} */
const changes = {};

chrome.storage.onChanged.addListener((updates, area) => {
  if (area !== 'local') return;
  for (const key of Object.keys(defaults)) {
    if (key in updates) {
      const fallback = defaults[/** @type {keyof Preferences} */ (key)];
      Object.assign(changes, { [key]: updates[key].newValue ?? fallback });
    }
  }
});

/** @type {Promise<Preferences> | undefined} */
let initialPreferences;

export async function getBackgroundPreferences() {
  initialPreferences ??= StorageService.get(defaults).catch(error => {
    initialPreferences = undefined;
    throw error;
  });
  return { ...await initialPreferences, ...changes };
}
