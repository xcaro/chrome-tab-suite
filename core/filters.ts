// =============================================================
// core/filters.ts — filter state + matching pipeline
// =============================================================

import { compileDomainFilter, normalizeUrlScope } from './domain-filter.ts';
import { normalizeUrl, isHttpTab, isDomainToken, normDomain } from './urls.ts';

// Each view owns its filter list. Initial tokens are copied so later edits stay local.
export function createFilterState(initialFilters: readonly string[] = []) {
  const filters = [...initialFilters];

  return {
    filters,

    add(raw: string) {
      for (const token of raw.split(',')) {
        const trimmed = token.trim();
        if (!trimmed) continue;
        const domain = normDomain(trimmed);
        const value = normalizeUrlScope(trimmed) ?? (isDomainToken(domain) ? domain : trimmed.toLowerCase());
        if (value && !filters.includes(value)) filters.push(value);
      }
    },

    removeAt(index: number) {
      filters.splice(index, 1);
    },

    clear() {
      filters.splice(0, filters.length);
    },

    shouldProcess(url: string | undefined) {
      return !!url && Boolean(normalizeUrl(url)) && compileDomainFilter(filters)(url);
    },

    filterTabs<T extends { url?: string | undefined }>(tabs: readonly T[]): (T & { url: string })[] {
      const matches = compileDomainFilter(filters);
      return tabs.filter((tab): tab is T & { url: string } => {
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
