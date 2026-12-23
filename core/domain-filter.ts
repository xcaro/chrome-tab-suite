import { isDomainToken, isProcessableUrl, normDomain } from './urls.ts';

type UrlScope = { url: URL; hasScheme: boolean };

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
