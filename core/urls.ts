import { registrableDomain } from './public-suffixes.ts';

type Address = { url?: string | undefined };
type UrlScope = { url: URL; hasScheme: boolean };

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

function parseUrlScope(value: string) {
  const raw = value.trim();
  const hasScheme = isProcessableUrl(raw.toLowerCase());
  if (!hasScheme && (!raw.includes('/') || !isDomainToken(raw.slice(0, raw.indexOf('/'))))) return null;

  try {
    const url = new URL(hasScheme ? raw : 'https://' + raw);
    if (url.pathname === '/' && !url.search && !url.hash && !url.port) return null;
    return { url, hasScheme };
  } catch {
    return null;
  }
}

export function normalizeUrlScope(value: string) {
  const scope = parseUrlScope(value);
  if (!scope) return null;
  return scope.hasScheme ? scope.url.href : scope.url.href.slice('https://'.length);
}

export function parseFilters(filters: readonly string[]) {
  const domains = [];
  const texts = [];
  const scopes = [];
  for (const value of filters) {
    const scope = parseUrlScope(value);
    if (scope) scopes.push(scope);
    else if (isDomainToken(value)) domains.push(value);
    else texts.push(value);
  }
  return { domains, texts, scopes };
}

function matchesUrlScope(url: URL, { url: scope, hasScheme }: UrlScope) {
  if (hasScheme) {
    if (url.origin !== scope.origin) return false;
  } else if (!['http:', 'https:'].includes(url.protocol) || normDomain(url.host) !== normDomain(scope.host)) {
    return false;
  }
  const prefix = scope.pathname.endsWith('/') || (!hasScheme && !scope.search && !scope.hash);
  const pathMatches = prefix ? url.pathname.startsWith(scope.pathname) : url.pathname === scope.pathname;
  return (
    pathMatches && (!scope.search || url.search === scope.search) && (!scope.hash || url.hash === scope.hash)
  );
}

// Compile the current tokens once so every tab in a scan uses the same criteria.
export function compileDomainFilter(filters: readonly string[]): (value: string | URL) => boolean {
  if (!filters.length) return () => true;
  const { domains, texts, scopes } = parseFilters(filters);
  const needles = texts.map((text) => text.toLowerCase());
  return (value) => {
    try {
      const url = value instanceof URL ? value : new URL(value);
      const host = url.hostname.toLowerCase().replace(/^www\./, '');
      const domainMatch = domains.some((domain) => host === domain || host.endsWith('.' + domain));
      if (!domainMatch && !scopes.some((scope) => matchesUrlScope(url, scope))) return false;
      return !needles.length || needles.some((text) => url.pathname.toLowerCase().includes(text));
    } catch {
      return false;
    }
  };
}

export function matchesDomainFilter(url: string | URL, filters: readonly string[]) {
  return compileDomainFilter(filters)(url);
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
