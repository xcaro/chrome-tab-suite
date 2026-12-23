import { registrableDomain } from './public-suffixes.ts';

type Address = { url?: string | undefined };

// =============================================================
// core/urls.ts — pure URL & domain helpers
// No DOM. No Chrome API. Safe to use in any context.
// =============================================================

export function normalizeUrl(url: string | undefined) {
  try {
    if (!url) return null;
    const u = new URL(url);
    if (/^(chrome|chrome-extension|about|edge|moz-extension):/.test(u.protocol)) return null;
    return u.href;
  } catch {
    return null;
  }
}

export function isHttpTab<T extends Address>(tab: T): tab is T & { url: string } {
  return !!(tab.url && /^https?:\/\/|^ftp:\/\//.test(tab.url));
}

export function isBlankTab(tab: Address) {
  const url = tab.url?.trim();
  return (
    !url ||
    /^(?:about:(?:blank|newtab|home)|chrome:\/\/(?:newtab|new-tab-page(?:-third-party)?))\/?(?:[?#].*)?$/i.test(
      url,
    )
  );
}

export function isBlankOrInternalTab(tab: Address) {
  return isBlankTab(tab) || /^(?:chrome:\/\/|about:(?:preferences|addons)(?:[?#/]|$))/i.test(tab.url ?? '');
}

export function managerGroup(tab: Address) {
  if (!tab.url || isBlankTab(tab)) return 'Blank tabs';
  const url = new URL(tab.url);
  if (url.protocol === 'about:') return 'about:' + url.pathname.toLowerCase();
  if (url.protocol === 'chrome:') return 'chrome://' + url.host;
  return parseDomainLevels(url.hostname).root;
}

// Internal images can be blocked before the image error handler runs.
export function canLoadFavicon(url: string | null | undefined): url is string {
  return Boolean(url && !/^chrome:/i.test(url));
}

export function isManagerTab(tab: Address) {
  return isHttpTab(tab) || isBlankOrInternalTab(tab);
}

export function isProcessableUrl(url: string | undefined): url is string {
  return !!(url && /^(https?|ftp):\/\//.test(url));
}

export function normDomain(raw: string) {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/.*$/, '');
}

export function isDomainToken(token: string) {
  return /^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)+$/.test(token);
}

const ROOT_DOMAIN_CACHE_MAX = 500;
const rootDomainCache = new Map<string, string>();

export function parseDomainLevels(hostname: string) {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  let root = rootDomainCache.get(host);
  if (root === undefined) {
    root = registrableDomain(host);
    if (rootDomainCache.size >= ROOT_DOMAIN_CACHE_MAX) {
      const oldest = rootDomainCache.keys().next();
      if (!oldest.done) rootDomainCache.delete(oldest.value);
    }
    rootDomainCache.set(host, root);
  }
  return { root, sub: host === root || host === 'www.' + root ? null : host };
}

export function isHostOnlyUrl(url: string) {
  try {
    const u = new URL(url);
    return (u.pathname === '/' || u.pathname === '') && !u.search && !u.hash;
  } catch {
    return false;
  }
}
