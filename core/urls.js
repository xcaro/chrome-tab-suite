// =============================================================
// core/urls.js — pure URL & domain helpers
// No DOM. No Chrome API. Safe to use in any context.
// =============================================================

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

export function parseFilters(filters) {
  return {
    domains: filters.filter(isDomainToken),
    texts:   filters.filter(f => !isDomainToken(f)),
  };
}

export function compileDomainFilter(filters) {
  if (!filters.length) return () => true;
  const { domains, texts } = parseFilters(filters);
  const needles = texts.map(text => text.toLowerCase());
  return value => {
    try {
      const url = value instanceof URL ? value : new URL(value);
      const host = url.hostname.toLowerCase().replace(/^www\./, '');
      if (!domains.some(domain => host === domain || host.endsWith('.' + domain))) return false;
      return !needles.length || needles.some(text => url.pathname.toLowerCase().includes(text));
    } catch {
      return false;
    }
  };
}

export function matchesDomainFilter(url, filters) {
  return compileDomainFilter(filters)(url);
}

const _PUBLIC_SUFFIXES = new Set([
  'co.uk','org.uk','me.uk','net.uk','ltd.uk','plc.uk',
  'com.au','net.au','org.au','edu.au',
  'com.vn','net.vn','org.vn','edu.vn',
  'com.br','net.br','org.br',
  'co.jp','ne.jp','or.jp','ac.jp',
  'co.in','net.in','org.in',
  'co.nz','net.nz','org.nz',
  'co.za','org.za','net.za',
  'com.sg','edu.sg','gov.sg',
  'com.hk','org.hk','net.hk',
  'com.tw','org.tw','net.tw',
  'com.mx','org.mx','net.mx',
  'com.ar','org.ar','net.ar',
  'com.tr','org.tr','net.tr',
  'com.ua','org.ua','net.ua',
  'com.my','com.ph','com.pk',
  'github.io','gitlab.io',
  'vercel.app','now.sh',
  'netlify.app',
  'pages.dev',
  'web.app',
  'firebaseapp.com',
  'appspot.com',
  'herokuapp.com',
  'fly.dev','fly.io',
  'railway.app',
  'onrender.com',
  'azurewebsites.net','azurestaticapps.net',
  'cloudfront.net',
  's3.amazonaws.com','amplifyapp.com',
  'execute-api.amazonaws.com',
  'surge.sh',
  'repl.co','replit.dev',
  'glitch.me',
  'workers.dev',
]);

const _ROOT_DOMAIN_CACHE_MAX = 500;
const _rootDomainCache = new Map();

function _isIPv4Address(hostname) {
  const parts = hostname.split('.');
  return parts.length === 4 && parts.every(part => {
    if (!/^\d+$/.test(part)) return false;
    const value = Number(part);
    return value >= 0 && value <= 255;
  });
}

function _getRootDomain(h) {
  if (_rootDomainCache.has(h)) return _rootDomainCache.get(h);
  let root;
  if (_isIPv4Address(h)) root = h;
  const parts = h.split('.');
  if (!root && parts.length >= 3) {
    const last2 = parts.slice(-2).join('.');
    if (_PUBLIC_SUFFIXES.has(last2)) {
      root = parts[parts.length - 3] + '.' + last2;
    } else {
      for (const suffix of _PUBLIC_SUFFIXES) {
        if (h.endsWith('.' + suffix)) {
          const prefix = h.slice(0, -(suffix.length + 1));
          const pfx    = prefix.split('.');
          root = pfx[pfx.length - 1] + '.' + suffix;
          break;
        }
      }
    }
  }
  if (!root) root = parts.length >= 2 ? parts.slice(-2).join('.') : h;
  if (_rootDomainCache.size >= _ROOT_DOMAIN_CACHE_MAX) _rootDomainCache.delete(_rootDomainCache.keys().next().value);
  _rootDomainCache.set(h, root);
  return root;
}

export function parseDomainLevels(hostname) {
  const h    = hostname.toLowerCase().replace(/^www\./, '');
  const root = _getRootDomain(h);
  return { root, sub: h !== root ? h : null };
}

export function isHostOnlyUrl(url) {
  try {
    const u = new URL(url);
    return (u.pathname === '/' || u.pathname === '') && !u.search && !u.hash;
  } catch { return false; }
}
