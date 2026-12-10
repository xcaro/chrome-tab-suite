const SEARCH_PATHS = new Map([
  ['google.com', '/search'],
  ['google.com.vn', '/search'],
  ['google.co.uk', '/search'],
  ['bing.com', '/search'],
  ['duckduckgo.com', '/'],
]);

function isSearchPage(url) {
  return (url.protocol === 'https:' || url.protocol === 'http:')
    && SEARCH_PATHS.get(url.hostname.replace(/^www\./, '')) === url.pathname
    && Boolean(url.searchParams.get('q')?.trim());
}

export function getSearchTabChildren(tabs, candidates, now, includeHost = () => true) {
  const parentIds = new Set(candidates.map(item => item.id));
  const parents = new Map();
  for (const tab of tabs) {
    if (parentIds.has(tab.id) && isSearchPage(new URL(tab.url))) parents.set(tab.id, tab);
  }

  const children = new Map();
  if (!parents.size) return children;
  for (const tab of tabs) {
    const parent = parents.get(tab.openerTabId);
    if (!parent || tab.id === parent.id || !Number.isInteger(tab.id) || tab.id < 0
      || Boolean(tab.incognito) !== Boolean(parent.incognito)) continue;

    let url;
    try { url = new URL(tab.url); } catch { continue; }
    if (!['http:', 'https:', 'ftp:'].includes(url.protocol)) continue;
    if (!includeHost(url.hostname)) continue;
    const accessed = tab.lastAccessed;
    const lastAccessed = Number.isFinite(accessed) && accessed > 0 && accessed <= now ? accessed : null;
    if (!children.has(parent.id)) children.set(parent.id, []);
    children.get(parent.id).push({
      id: tab.id, title: tab.title || url.href, host: url.hostname, lastAccessed, active: Boolean(tab.active),
    });
  }

  for (const [id, list] of children) {
    if (list.some(child => child.lastAccessed > parents.get(id).lastAccessed)) {
      list.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0) || a.id - b.id);
    } else {
      children.delete(id);
    }
  }
  return children;
}
