/** @typedef {'list' | 'tree'} ManagerView */
/** @typedef {'priority' | 'domain'} RecommendationsView */
/** @typedef {'autoDetect' | 'keepNewest'} Toggle */
/** @typedef {{ autoDetect: boolean, keepNewest: boolean, enabledFeatures: { badge?: boolean, dedup?: boolean } }} Preferences */
/** @typedef {{ uiMode: string, theme: string, managerView: string, recommendationsView: string }} UiPreferences */

// =============================================================
// platform/chrome/storage.js — Chrome storage adapter
// =============================================================

const exclusionKey = 'recommendationExcludedDomains';
/**
 * @param {unknown} value
 * @returns {ManagerView}
 */
const normalizeManagerView = value => value === 'tree' ? 'tree' : 'list';

/**
 * @param {unknown} value
 * @returns {RecommendationsView}
 */
const normalizeRecommendationsView = value => value === 'domain' ? 'domain' : 'priority';

export const StorageService = {
  /**
   * @param {Preferences} keys
   * @returns {Promise<Preferences>}
   */
  async get(keys) {
    return chrome.storage.local.get(keys);
  },

  /** @param {Toggle} key */
  async isEnabled(key, defaultValue = false) {
    /** @type {Record<string, boolean>} */
    const result = await chrome.storage.local.get({ [key]: defaultValue });
    return result[key];
  },

  /**
   * @param {Toggle} key
   * @param {boolean} value
   */
  async setEnabled(key, value) {
    return chrome.storage.local.set({ [key]: value });
  },

  /** @param {Partial<Preferences>} defaults */
  async initDefaults(defaults) {
    return chrome.storage.local.set(defaults);
  },

  async getUiPreferences() {
    /** @type {UiPreferences} */
    const prefs = await chrome.storage.sync.get({
      theme: 'system', uiMode: 'sidepanel', managerView: 'list', recommendationsView: 'priority',
    });
    return {
      ...prefs,
      managerView: normalizeManagerView(prefs.managerView),
      recommendationsView: normalizeRecommendationsView(prefs.recommendationsView),
      uiMode: prefs.uiMode === 'popup' || prefs.uiMode === 'sidepanel' ? prefs.uiMode : 'sidepanel',
    };
  },

  async getUiMode() {
    const { uiMode = 'sidepanel' } = await chrome.storage.sync.get({ uiMode: 'sidepanel' });
    return uiMode === 'popup' || uiMode === 'sidepanel' ? uiMode : 'sidepanel';
  },

  /** @param {string} uiMode */
  async setUiMode(uiMode) {
    const normalized = uiMode === 'popup' || uiMode === 'sidepanel' ? uiMode : 'sidepanel';
    return chrome.storage.sync.set({ uiMode: normalized });
  },

  /** @param {string} theme */
  async setTheme(theme) {
    return chrome.storage.sync.set({ theme });
  },

  /** @param {string} value */
  async setManagerView(value) {
    return chrome.storage.sync.set({ managerView: normalizeManagerView(value) });
  },

  /** @param {(view: ManagerView) => void} listener */
  onManagerViewChanged(listener) {
    chrome.storage.sync.onChanged.addListener(changes => {
      if (changes.managerView) listener(normalizeManagerView(changes.managerView.newValue));
    });
  },

  /** @param {string} value */
  async setRecommendationsView(value) {
    return chrome.storage.sync.set({ recommendationsView: normalizeRecommendationsView(value) });
  },

  /** @param {(view: RecommendationsView) => void} listener */
  onRecommendationsViewChanged(listener) {
    chrome.storage.sync.onChanged.addListener(changes => {
      if (changes.recommendationsView) listener(normalizeRecommendationsView(changes.recommendationsView.newValue));
    });
  },

  async getRecommendationExclusions() {
    /** @type {{ recommendationExcludedDomains: string[] }} */
    const result = await chrome.storage.local.get({ [exclusionKey]: [] });
    return result[exclusionKey];
  },

  /** @param {{ add?: string[], remove?: string }} change */
  async updateRecommendationExclusions({ add = [], remove }) {
    // Popup and side panel can edit the same preference concurrently.
    return navigator.locks.request(exclusionKey, async () => {
      const current = await this.getRecommendationExclusions();
      const domains = new Set(current);
      for (const domain of add) domains.add(domain);
      if (remove !== undefined) domains.delete(remove);
      if (domains.size !== current.length || current.some(domain => !domains.has(domain))) {
        await chrome.storage.local.set({ [exclusionKey]: [...domains] });
      }
      return [...domains];
    });
  },

  /** @param {(domains: string[]) => void} listener */
  onRecommendationExclusionsChanged(listener) {
    chrome.storage.local.onChanged.addListener(changes => {
      if (changes[exclusionKey]) {
        const value = changes[exclusionKey].newValue;
        listener(Array.isArray(value) ? value : []);
      }
    });
  },
};
