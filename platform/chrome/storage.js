// =============================================================
// platform/chrome/storage.js — Chrome storage adapter
// =============================================================

const exclusionKey = 'recommendationExcludedDomains';

export const StorageService = {
  async get(keys) {
    return chrome.storage.local.get(keys);
  },

  async isEnabled(key, defaultValue = false) {
    const result = await chrome.storage.local.get({ [key]: defaultValue });
    return result[key];
  },

  async setEnabled(key, value) {
    return chrome.storage.local.set({ [key]: value });
  },

  async initDefaults(defaults) {
    return chrome.storage.local.set(defaults);
  },

  async getUiPreferences() {
    const prefs = await chrome.storage.sync.get({ theme: 'system', uiMode: 'sidepanel' });
    return {
      ...prefs,
      uiMode: prefs.uiMode === 'popup' || prefs.uiMode === 'sidepanel' ? prefs.uiMode : 'sidepanel',
    };
  },

  async getUiMode() {
    const { uiMode = 'sidepanel' } = await chrome.storage.sync.get({ uiMode: 'sidepanel' });
    return uiMode === 'popup' || uiMode === 'sidepanel' ? uiMode : 'sidepanel';
  },

  async setUiMode(uiMode) {
    const normalized = uiMode === 'popup' || uiMode === 'sidepanel' ? uiMode : 'sidepanel';
    return chrome.storage.sync.set({ uiMode: normalized });
  },

  async setTheme(theme) {
    return chrome.storage.sync.set({ theme });
  },

  async getRecommendationExclusions() {
    const result = await chrome.storage.local.get({ [exclusionKey]: [] });
    return result[exclusionKey];
  },

  async updateRecommendationExclusions({ add = [], remove }) {
    // Popup and side panel can edit the same preference concurrently.
    return navigator.locks.request(exclusionKey, async () => {
      const current = await this.getRecommendationExclusions();
      const domains = new Set(current);
      for (const domain of add) domains.add(domain);
      domains.delete(remove);
      if (domains.size !== current.length || current.some(domain => !domains.has(domain))) {
        await chrome.storage.local.set({ [exclusionKey]: [...domains] });
      }
      return [...domains];
    });
  },

  onRecommendationExclusionsChanged(listener) {
    chrome.storage.local.onChanged.addListener(changes => {
      if (changes[exclusionKey]) listener(changes[exclusionKey].newValue ?? []);
    });
  },
};
