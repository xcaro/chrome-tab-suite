/** @import { ManagerView, Preferences, RecommendationsView } from '@platform/contracts' */
/** @typedef {'autoDetect' | 'keepNewest'} Toggle */
/** @typedef {{ uiMode: string, theme: string, managerView: string, recommendationsView: string }} UiPreferences */

import { storage } from '@platform/driver';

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

/** @param {unknown} value */
const normalizeUiMode = value => value === 'popup' ? 'popup' : 'sidepanel';

export const StorageService = {
  /** @type {typeof storage.onChanged} */
  onChanged: listener => storage.onChanged(listener),

  /**
   * @param {Preferences} keys
   * @returns {Promise<Preferences>}
   */
  async get(keys) {
    return storage.local.get(keys);
  },

  /** @param {Toggle} key */
  async isEnabled(key, defaultValue = false) {
    /** @type {Record<string, boolean>} */
    const result = await storage.local.get({ [key]: defaultValue });
    return result[key];
  },

  /**
   * @param {Toggle} key
   * @param {boolean} value
   */
  async setEnabled(key, value) {
    return storage.local.set({ [key]: value });
  },

  async initDefaults() {
    // An unpacked install can still have preferences from an earlier load.
    const [local, sync] = await Promise.all([
      storage.local.get({ autoDetect: null, enabledFeatures: null }),
      storage.sync.get({ uiMode: null }),
    ]);
    /** @type {Partial<Preferences>} */
    const missing = {};
    if (local.autoDetect == null) missing.autoDetect = false;
    if (local.enabledFeatures == null) missing.enabledFeatures = {};
    if (Object.keys(missing).length) await storage.local.set(missing);
    if (sync.uiMode == null) await storage.sync.set({ uiMode: 'sidepanel' });
  },

  async getUiPreferences() {
    /** @type {UiPreferences} */
    const prefs = await storage.sync.get({
      theme: 'system', uiMode: 'sidepanel', managerView: 'list', recommendationsView: 'priority',
    });
    return {
      ...prefs,
      managerView: normalizeManagerView(prefs.managerView),
      recommendationsView: normalizeRecommendationsView(prefs.recommendationsView),
      uiMode: normalizeUiMode(prefs.uiMode),
    };
  },

  async getUiMode() {
    const { uiMode = 'sidepanel' } = await storage.sync.get({ uiMode: 'sidepanel' });
    return normalizeUiMode(uiMode);
  },

  /** @param {string} uiMode */
  async setUiMode(uiMode) {
    return storage.sync.set({ uiMode: normalizeUiMode(uiMode) });
  },

  /** @param {string} theme */
  async setTheme(theme) {
    return storage.sync.set({ theme });
  },

  /** @param {string} value */
  async setManagerView(value) {
    return storage.sync.set({ managerView: normalizeManagerView(value) });
  },

  /** @param {(view: ManagerView) => void} listener */
  onManagerViewChanged(listener) {
    return storage.sync.onChanged(changes => {
      if (changes.managerView) listener(normalizeManagerView(changes.managerView.newValue));
    });
  },

  /** @param {string} value */
  async setRecommendationsView(value) {
    return storage.sync.set({ recommendationsView: normalizeRecommendationsView(value) });
  },

  /** @param {(view: RecommendationsView) => void} listener */
  onRecommendationsViewChanged(listener) {
    return storage.sync.onChanged(changes => {
      if (changes.recommendationsView) listener(normalizeRecommendationsView(changes.recommendationsView.newValue));
    });
  },

  async getRecommendationExclusions() {
    /** @type {{ recommendationExcludedDomains: string[] }} */
    const result = await storage.local.get({ [exclusionKey]: [] });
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
        await storage.local.set({ [exclusionKey]: [...domains] });
      }
      return [...domains];
    });
  },

  /** @param {(domains: string[]) => void} listener */
  onRecommendationExclusionsChanged(listener) {
    return storage.local.onChanged(changes => {
      if (changes[exclusionKey]) {
        const value = changes[exclusionKey].newValue;
        listener(Array.isArray(value) ? value : []);
      }
    });
  },
};
