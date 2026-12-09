import { StorageService } from '../platform/chrome/storage.js';

const defaults = { autoDetect: false, keepNewest: true, enabledFeatures: {} };
const changes = {};

chrome.storage.onChanged.addListener((updates, area) => {
  if (area !== 'local') return;
  for (const key of Object.keys(defaults)) {
    if (key in updates) changes[key] = updates[key].newValue ?? defaults[key];
  }
});

let initialPreferences;

export async function getBackgroundPreferences() {
  initialPreferences ??= StorageService.get(defaults).catch(error => {
    initialPreferences = undefined;
    throw error;
  });
  return { ...await initialPreferences, ...changes };
}
