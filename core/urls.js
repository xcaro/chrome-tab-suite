/** @typedef {{ url?: string }} Address */
/** @typedef {{ url: URL, hasScheme: boolean }} UrlScope */

// =============================================================
// core/urls.js — pure URL & domain helpers
// No DOM. No Chrome API. Safe to use in any context.
// =============================================================

import { registrableDomain } from './public-suffixes.js';

/** @param {string | undefined} url */
export function normalizeUrl(url) {
  try {
    if (!url) return null;
    const u = new URL(url);
    if (/^(chrome|chrome-extension|about|edge|moz-extension):/.test(u.protocol)) return null;
    return u.href;
  } catch { return null; }
}

/**
 * @param {Address} tab
 * @returns {tab is Address & { url: string }}
 */
export function isHttpTab(tab) {
  return !!(tab.url && /^https?:\/\/|^ftp:\/\//.test(tab.url));
}

/** @param {Address} tab */
export function isBlankTab(tab) {
  const url = tab.url?.trim();
  return !url || /^(?:about:(?:blank|newtab|home)|chrome:\/\/(?:newtab|new-tab-page(?:-third-party)?))\/?(?:[?#].*)?$/i.test(url);
}

/** @param {Address} tab */
export function isBlankOrInternalTab(tab) {
  return isBlankTab(tab) || /^(?:chrome:\/\/|about:(?:preferences|addons)(?:[?#/]|$))/i.test(tab.url ?? '');
}

/** @param {Address} tab */
export function managerGroup(tab) {
  if (!tab.url || isBlankTab(tab)) return 'Blank tabs';
  const url = new URL(tab.url);
  if (url.protocol === 'about:') return 'about:' + url.pathname.toLowerCase();
  if (url.protocol === 'chrome:') return 'chrome://' + url.host;
  return parseDomainLevels(url.hostname).root;
}

// Internal images can be blocked before the image error handler runs.
/**
 * @param {string | null | undefined} url
 * @returns {url is string}
 */
export function canLoadFavicon(url) {
  return Boolean(url && !/^chrome:/i.test(url));
}

/** @param {Address} tab */
export function isManagerTab(tab) {
  return isHttpTab(tab) || isBlankOrInternalTab(tab);
}

/**
 * @param {string | undefined} url
 * @returns {url is string}
 */
export function isProcessableUrl(url) {
  return !!(url && /^(https?|ftp):\/\//.test(url));
}

/** @param {string} raw */
export function normDomain(raw) {
  return raw.trim().toLowerCase()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/.*$/, '');
}

/** @param {string} token */
export function isDomainToken(token) {
  return /^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)+$/.test(token);
}

/** @param {string} value */
function parseUrlScope(value) {
  const raw = value.trim();
  const hasScheme = isProcessableUrl(raw.toLowerCase());
  if (!hasScheme && (!raw.includes('/') || !isDomainToken(raw.split('/')[0]))) return null;

  try {
    const url = new URL(hasScheme ? raw : 'https://' + raw);
    if (url.pathname === '/' && !url.search && !url.hash && !url.port) return null;
    return { url, hasScheme };
  } catch {
    return null;
  }
}

/** @param {string} value */
export function normalizeUrlScope(value) {
  const scope = parseUrlScope(value);
  if (!scope) return null;
  return scope.hasScheme ? scope.url.href : scope.url.href.slice('https://'.length);
}

/** @param {readonly string[]} filters */
export function parseFilters(filters) {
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

/**
 * @param {URL} url
 * @param {UrlScope} scopeInfo
 */
function matchesUrlScope(url, { url: scope, hasScheme }) {
  if (hasScheme) {
    if (url.origin !== scope.origin) return false;
  } else if (!['http:', 'https:'].includes(url.protocol) || normDomain(url.host) !== normDomain(scope.host)) {
    return false;
  }
  const prefix = scope.pathname.endsWith('/') || (!hasScheme && !scope.search && !scope.hash);
  const pathMatches = prefix ? url.pathname.startsWith(scope.pathname) : url.pathname === scope.pathname;
  return pathMatches && (!scope.search || url.search === scope.search) && (!scope.hash || url.hash === scope.hash);
}

/**
 * Compile the current tokens once so every tab in a scan uses the same criteria.
 * @param {readonly string[]} filters
 * @returns {(value: string | URL) => boolean}
 */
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

/**
 * @param {string | URL} url
 * @param {readonly string[]} filters
 */
export function matchesDomainFilter(url, filters) {
  return compileDomainFilter(filters)(url);
}

const ROOT_DOMAIN_CACHE_MAX = 500;
/** @type {Map<string, string>} */
const rootDomainCache = new Map();

/** @param {string} hostname */
export function parseDomainLevels(hostname) {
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

/** @param {string} url */
export function isHostOnlyUrl(url) {
  try {
    const u = new URL(url);
    return (u.pathname === '/' || u.pathname === '') && !u.search && !u.hash;
  } catch { return false; }
}
