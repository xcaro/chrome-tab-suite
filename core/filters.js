// =============================================================
// core/filters.js — filter state + matching pipeline
// =============================================================

import { compileDomainFilter, normalizeUrl, normalizeUrlScope, isHttpTab, isDomainToken, normDomain } from './urls.js';

export function createFilterState(initialFilters = []) {
  const filters = [...initialFilters];

  return {
    filters,

    add(raw) {
      for (const token of raw.split(',')) {
        const trimmed = token.trim();
        if (!trimmed) continue;
        const domain = normDomain(trimmed);
        const value = normalizeUrlScope(trimmed) ?? (isDomainToken(domain) ? domain : trimmed.toLowerCase());
        if (value && !filters.includes(value)) filters.push(value);
      }
    },

    removeAt(index) {
      filters.splice(index, 1);
    },

    clear() {
      filters.splice(0, filters.length);
    },

    shouldProcess(url) {
      return Boolean(normalizeUrl(url)) && compileDomainFilter(filters)(url);
    },

    filterTabs(tabs) {
      const matches = compileDomainFilter(filters);
      return tabs.filter(tab => {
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
