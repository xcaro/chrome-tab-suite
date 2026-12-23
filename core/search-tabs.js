/** @import { Tab, ConfirmedPage, SearchChild } from './types.js' */

import { sameTabContext } from './tab-actions.js';

const SEARCH_PATHS = new Map([
  ['google.com', '/search'],
  ['google.com.vn', '/search'],
  ['google.co.uk', '/search'],
  ['bing.com', '/search'],
  ['duckduckgo.com', '/'],
]);

/** @param {URL} url */
function isSearchPage(url) {
  return (url.protocol === 'https:' || url.protocol === 'http:')
    && SEARCH_PATHS.get(url.hostname.replace(/^www\./, '')) === url.pathname
    && Boolean(url.searchParams.get('q')?.trim());
}

/**
 * @param {Tab[]} tabs
 * @param {ConfirmedPage[]} candidates
 * @param {number} now
 * @param {(url: URL) => boolean} [includeUrl]
 */
export function getSearchTabChildren(tabs, candidates, now, includeUrl = () => true) {
  const parentIds = new Set(candidates.map(item => item.id));
  /** @type {Map<number, Tab>} */
  const parents = new Map();
  for (const tab of tabs) {
    if (tab.url && parentIds.has(tab.id) && isSearchPage(new URL(tab.url))) parents.set(tab.id, tab);
  }

  /** @type {Map<number, SearchChild[]>} */
  const children = new Map();
  if (!parents.size) return children;
  for (const tab of tabs) {
    if (tab.openerTabId === undefined || !tab.url) continue;
    const parent = parents.get(tab.openerTabId);
    if (!parent || tab.id === parent.id || !Number.isInteger(tab.id) || tab.id < 0
      || !sameTabContext(tab, parent)) continue;

    let url;
    try { url = new URL(tab.url); } catch { continue; }
    if (!['http:', 'https:', 'ftp:'].includes(url.protocol)) continue;
    if (!includeUrl(url)) continue;
    const accessed = tab.lastAccessed;
    const lastAccessed = accessed !== undefined && Number.isFinite(accessed) && accessed > 0 && accessed <= now ? accessed : null;
    const list = children.get(parent.id) ?? [];
    children.set(parent.id, list);
    list.push({
      id: tab.id, title: tab.title || url.href, host: url.hostname, lastAccessed, active: Boolean(tab.active),
    });
  }

  for (const [id, list] of children) {
    const parentAccess = parents.get(id)?.lastAccessed;
    if (parentAccess !== undefined && list.some(child => (child.lastAccessed ?? 0) > parentAccess)) {
      list.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0) || a.id - b.id);
    } else {
      children.delete(id);
    }
  }
  return children;
}
