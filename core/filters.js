// =============================================================
// core/filters.js — filter state + matching pipeline
// =============================================================

import { compileDomainFilter, normalizeUrl, normalizeUrlScope, isHttpTab, isDomainToken, normDomain } from './urls.js';

/**
 * Each view owns its filter list. Initial tokens are copied so later edits stay local.
 * @param {readonly string[]} [initialFilters]
 */
export function createFilterState(initialFilters = []) {
  const filters = [...initialFilters];

  return {
    filters,

    /** @param {string} raw */
    add(raw) {
      for (const token of raw.split(',')) {
        const trimmed = token.trim();
        if (!trimmed) continue;
        const domain = normDomain(trimmed);
        const value = normalizeUrlScope(trimmed) ?? (isDomainToken(domain) ? domain : trimmed.toLowerCase());
        if (value && !filters.includes(value)) filters.push(value);
      }
    },

    /** @param {number} index */
    removeAt(index) {
      filters.splice(index, 1);
    },

    clear() {
      filters.splice(0, filters.length);
    },

    /** @param {string | undefined} url */
    shouldProcess(url) {
      return !!url && Boolean(normalizeUrl(url)) && compileDomainFilter(filters)(url);
    },

    /**
     * @template {{ url?: string }} T
     * @param {readonly T[]} tabs
     * @returns {(T & {url: string})[]}
     */
    filterTabs(tabs) {
      const matches = compileDomainFilter(filters);
      return tabs.filter(/** @returns {tab is T & {url: string}} */ tab => {
        if (!isHttpTab(tab)) return false;
        try {
          return matches(new URL(tab.url));
        } catch {
          return false;
        }
      });
    },

    hasFilters() {
      return filters.length > 0;
    },
  };
}
