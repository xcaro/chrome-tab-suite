import { isHttpTab, parseDomainLevels } from './urls.js';

export function isFixedTab(tab) {
  return Boolean(tab.pinned || tab.groupId >= 0 || tab.splitViewId >= 0);
}

function domainKey(tab) {
  if (isHttpTab(tab)) {
    try {
      return parseDomainLevels(new URL(tab.url).hostname).root;
    } catch { /* Treat an invalid URL as its own entry. */ }
  }
  return tab.id;
}

export function planTabOrder(tabs, openedOrder = {}) {
  const order = [];
  const domains = new Map();

  function appendDomains() {
    for (const ids of domains.values()) {
      // Stable sorting keeps tabs with no recorded opening order in their original order.
      ids.sort((a, b) => (openedOrder[a] ?? 0) - (openedOrder[b] ?? 0));
      for (const id of ids) order.push(id);
    }
    domains.clear();
  }

  for (const tab of tabs) {
    if (isFixedTab(tab)) {
      appendDomains();
      order.push(tab.id);
      continue;
    }
    const key = domainKey(tab);
    if (!domains.has(key)) domains.set(key, []);
    domains.get(key).push(tab.id);
  }
  appendDomains();
  return order;
}
