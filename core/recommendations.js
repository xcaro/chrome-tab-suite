/** @import { Tab, ConfirmedPage } from './types.js' */

import { isDomainToken, isProcessableUrl, normalizeUrl } from './urls.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_TIERS = [
  { days: 90, tier: 'Very stale', priority: 1 },
  { days: 30, tier: 'Stale', priority: 2 },
  { days: 7, tier: 'Review', priority: 3 },
];

/** @param {string} entry */
export function parseRecommendationExclusion(entry) {
  const [host] = entry.split('/', 1);
  const domain = host.toLowerCase().replace(/\.$/, '');
  if (!isDomainToken(domain) || domain.length > 253 || domain.split('.').some(label => label.length > 63)) return null;
  if (entry === host || entry === host + '/') return { domain, path: '' };
  if (/[?#\\\s]/.test(entry)) return null;

  try {
    // Use the same path encoding as tab URLs without turning a path like /.. into a site-wide exclusion.
    const path = new URL('https://' + entry).pathname.replace(/\/+$/, '');
    return path ? { domain, path } : null;
  } catch {
    return null;
  }
}

/**
 * @param {readonly string[]} entries
 * @returns {(value: string | URL) => boolean}
 */
export function compileRecommendationExclusions(entries) {
  const rules = entries.map(parseRecommendationExclusion).filter(rule => rule !== null);
  if (!rules.length) return () => false;
  return value => {
    const url = value instanceof URL ? value : new URL(value);
    const host = url.hostname.replace(/\.$/, '');
    return rules.some(({ domain, path }) =>
      (host === domain || host.endsWith('.' + domain))
      && (!path || url.pathname === path || url.pathname.startsWith(path + '/')));
  };
}

/** @param {Tab} tab */
function isProtected(tab) {
  return tab.active || tab.pinned;
}

/** @param {Tab} tab */
function hasTabId(tab) {
  return Number.isInteger(tab.id) && tab.id >= 0;
}

/**
 * @param {ConfirmedPage} candidate
 * @param {ConfirmedPage} confirmed
 */
export function matchesRecommendation(candidate, confirmed) {
  return candidate.id === confirmed.id && candidate.url === confirmed.url
    && candidate.reasonCode === confirmed.reasonCode
    && candidate.cookieStoreId === confirmed.cookieStoreId && candidate.cookieStoreId !== null
    && candidate.incognito === confirmed.incognito;
}

/** @param {Tab[]} tabs */
export function getRecommendations(tabs, { now = Date.now() } = {}) {
  const stale = [];
  for (const tab of tabs) {
    const { id, url, title, lastAccessed } = tab;
    if (!hasTabId(tab) || isProtected(tab)) continue;
    if (!isProcessableUrl(url) || !normalizeUrl(url)) continue;
    if (lastAccessed === undefined || !Number.isFinite(lastAccessed) || lastAccessed <= 0 || lastAccessed > now) continue;

    const ageDays = Math.floor((now - lastAccessed) / DAY_MS);
    const ageTier = STALE_TIERS.find(({ days }) => ageDays >= days);
    if (!ageTier) continue;
    stale.push({
      id, url, title, lastAccessed, ageDays,
      ...(tab.cookieStoreId === undefined ? {} : { cookieStoreId: tab.cookieStoreId, incognito: tab.incognito }),
      reasonCode: 'stale',
      tier: ageTier.tier,
      reason: `Not accessed for ${ageDays} days`,
      priority: ageTier.priority,
    });
  }

  stale.sort((a, b) => a.priority - b.priority || a.lastAccessed - b.lastAccessed || a.id - b.id);
  return stale;
}
