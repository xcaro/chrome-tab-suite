// =============================================================
// core/urls.js — pure URL & domain helpers
// No DOM. No Chrome API. Safe to use in any context.
// =============================================================

import { registrableDomain } from './public-suffixes.js';

export function normalizeUrl(url) {
  try {
    if (!url) return null;
    const u = new URL(url);
    if (/^(chrome|chrome-extension|about|edge|moz-extension):/.test(u.protocol)) return null;
    return u.href;
  } catch { return null; }
}

export function isHttpTab(tab) {
  return !!(tab.url && /^https?:\/\/|^ftp:\/\//.test(tab.url));
}

export function isProcessableUrl(url) {
  return !!(url && /^(https?|ftp):\/\//.test(url));
}

export function normDomain(raw) {
  return raw.trim().toLowerCase()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/.*$/, '');
}

export function isDomainToken(token) {
  return /^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)+$/.test(token);
}

export function normalizeUrlScope(value) {
  const raw = value.trim();
  const absolute = isProcessableUrl(raw.toLowerCase());
  if (!absolute && !isDomainToken(raw.split('/')[0])) return null;
  if (!absolute && !raw.includes('/')) return null;

  try {
    const url = new URL(absolute ? raw : 'https://' + raw);
    return url.pathname !== '/' || url.search || url.hash || url.port ? url.href : null;
  } catch {
    return null;
  }
}

export function parseFilters(filters) {
  const domains = [];
  const texts = [];
  const scopes = [];
  for (const value of filters) {
    const scope = normalizeUrlScope(value);
    if (scope) scopes.push(new URL(scope));
    else if (isDomainToken(value)) domains.push(value);
    else texts.push(value);
  }
  return { domains, texts, scopes };
}

function matchesUrlScope(url, scope) {
  if (url.origin !== scope.origin) return false;
  if (scope.pathname.endsWith('/') ? !url.pathname.startsWith(scope.pathname) : url.pathname !== scope.pathname) {
    return false;
  }
  return (!scope.search || url.search === scope.search) && (!scope.hash || url.hash === scope.hash);
}

export function compileDomainFilter(filters) {
  if (!filters.length) return () => true;
  const { domains, texts, scopes } = parseFilters(filters);
  const needles = texts.map(text => text.toLowerCase());
  return value => {
    try {
      const url = value instanceof URL ? value : new URL(value);
      const host = url.hostname.toLowerCase().replace(/^www\./, '');
      const domainMatch = domains.some(domain => host === domain || host.endsWith('.' + domain));
      if (!domainMatch && !scopes.some(scope => matchesUrlScope(url, scope))) return false;
      return !needles.length || needles.some(text => url.pathname.toLowerCase().includes(text));
    } catch {
      return false;
    }
  };
}

export function matchesDomainFilter(url, filters) {
  return compileDomainFilter(filters)(url);
}

const ROOT_DOMAIN_CACHE_MAX = 500;
const rootDomainCache = new Map();

export function parseDomainLevels(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  let root = rootDomainCache.get(host);
  if (root === undefined) {
    root = registrableDomain(host);
    if (rootDomainCache.size >= ROOT_DOMAIN_CACHE_MAX) {
      rootDomainCache.delete(rootDomainCache.keys().next().value);
    }
    rootDomainCache.set(host, root);
  }
  return { root, sub: host === root || host === 'www.' + root ? null : host };
}

export function isHostOnlyUrl(url) {
  try {
    const u = new URL(url);
    return (u.pathname === '/' || u.pathname === '') && !u.search && !u.hash;
  } catch { return false; }
}
