import type { UiMode, ManagerView, Preferences, RecommendationsView } from '@platform/contracts';
import { storage } from '@platform/driver';

type Toggle = 'autoDetect' | 'keepNewest';
type UiPreferences = { uiMode: string; theme: string; managerView: string; recommendationsView: string };

const exclusionKey = 'recommendationExcludedDomains';
const normalizeManagerView = (value: unknown): ManagerView => (value === 'tree' ? 'tree' : 'list');

const normalizeRecommendationsView = (value: unknown): RecommendationsView =>
  value === 'domain' ? 'domain' : 'priority';

const normalizeUiMode = (value: unknown): UiMode => (value === 'popup' ? 'popup' : 'sidepanel');

export const StorageService = {
  onChanged: (listener: Parameters<typeof storage.onChanged>[0]) => storage.onChanged(listener),

  async get(keys: Preferences): Promise<Preferences> {
    return storage.local.get(keys);
  },

  async isEnabled(key: Toggle, defaultValue = false) {
    const result: Record<string, boolean> = await storage.local.get({ [key]: defaultValue });
    return result[key] ?? defaultValue;
  },

  async setEnabled(key: Toggle, value: boolean) {
    return storage.local.set({ [key]: value });
  },

  async initDefaults() {
    // An unpacked install can still have preferences from an earlier load.
    const [local, sync] = await Promise.all([
      storage.local.get({ autoDetect: null, enabledFeatures: null }),
      storage.sync.get({ uiMode: null }),
    ]);
    const missing: Partial<Preferences> = {};
    if (local.autoDetect == null) missing.autoDetect = false;
    if (local.enabledFeatures == null) missing.enabledFeatures = {};
    if (Object.keys(missing).length) await storage.local.set(missing);
    if (sync.uiMode == null) await storage.sync.set({ uiMode: 'sidepanel' });
  },

  async getUiPreferences() {
    const prefs: UiPreferences = await storage.sync.get({
      theme: 'system',
      uiMode: 'sidepanel',
      managerView: 'list',
      recommendationsView: 'priority',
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

  async setUiMode(uiMode: string) {
    return storage.sync.set({ uiMode: normalizeUiMode(uiMode) });
  },

  async setTheme(theme: string) {
    return storage.sync.set({ theme });
  },

  async setManagerView(value: string) {
    return storage.sync.set({ managerView: normalizeManagerView(value) });
  },

  onManagerViewChanged(listener: (view: ManagerView) => void) {
    return storage.sync.onChanged((changes) => {
      if (changes.managerView) listener(normalizeManagerView(changes.managerView.newValue));
    });
  },

  async setRecommendationsView(value: string) {
    return storage.sync.set({ recommendationsView: normalizeRecommendationsView(value) });
  },

  onRecommendationsViewChanged(listener: (view: RecommendationsView) => void) {
    return storage.sync.onChanged((changes) => {
      if (changes.recommendationsView)
        listener(normalizeRecommendationsView(changes.recommendationsView.newValue));
    });
  },

  async getRecommendationExclusions() {
    const result: { recommendationExcludedDomains: string[] } = await storage.local.get({
      [exclusionKey]: [],
    });
    return result[exclusionKey];
  },

  async updateRecommendationExclusions({ add = [], remove }: { add?: string[]; remove?: string }) {
    // Popup and side panel can edit the same preference concurrently.
    return navigator.locks.request(exclusionKey, async () => {
      const current = await this.getRecommendationExclusions();
      const domains = new Set(current);
      for (const domain of add) domains.add(domain);
      if (remove !== undefined) domains.delete(remove);
      if (domains.size !== current.length || current.some((domain) => !domains.has(domain))) {
        await storage.local.set({ [exclusionKey]: [...domains] });
      }
      return [...domains];
    });
  },

  onRecommendationExclusionsChanged(listener: (domains: string[]) => void) {
    return storage.local.onChanged((changes) => {
      if (changes[exclusionKey]) {
        const value = changes[exclusionKey].newValue;
        listener(
          Array.isArray(value)
            ? value.filter((entry: unknown): entry is string => typeof entry === 'string')
            : [],
        );
      }
    });
  },
};
