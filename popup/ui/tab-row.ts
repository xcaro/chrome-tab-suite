import type { Tab } from '@core/types';
import type { NodeState } from './keyed-list.ts';
import type { RowOptions } from './list-types.d.ts';
import { hasPendingNavigation } from '@core/tab-actions';
import { canLoadFavicon, isBlankTab, isHttpTab } from '@core/urls';
import { memoizeNode } from './keyed-list.ts';

type FaviconOptions = { classPrefix?: string };

// =============================================================
// popup/ui/tab-row.ts
// =============================================================

// The position is only displayed for blank tabs. Other rows can move without
// replacing the buttons that focus or close this page.
export function reuseTabRow(state: NodeState, tab: Tab, create: () => HTMLElement, extra: unknown[] = []) {
  return memoizeNode(
    state,
    [
      tab.id,
      tab.windowId,
      tab.url,
      tab.title,
      tab.active,
      tab.incognito,
      tab.cookieStoreId,
      tab.favIconUrl,
      isBlankTab(tab) && tab.index,
      hasPendingNavigation(tab),
      ...extra,
    ],
    create,
  );
}

function makeFavicon(favIconUrl: string | null | undefined, { classPrefix = 'tabset' }: FaviconOptions = {}) {
  const fallback = () => {
    const el = document.createElement('span');
    el.textContent = '🌐';
    el.style.cssText = 'font-size:12px;flex-shrink:0';
    return el;
  };

  if (!canLoadFavicon(favIconUrl)) return fallback();

  const makeImg = (src: string, onError: () => HTMLElement) => {
    const img = document.createElement('img');
    img.className = `${classPrefix}-favicon`;
    img.src = src;
    img.addEventListener('error', () => {
      if (img.parentNode) img.replaceWith(onError());
    });
    return img;
  };

  return makeImg(favIconUrl, fallback);
}

export function buildBookmarkRibbon(label = 'This URL is bookmarked') {
  const ribbon = document.createElement('span');
  ribbon.className = 'bookmark-ribbon';
  ribbon.title = label;
  ribbon.setAttribute('role', 'img');
  ribbon.setAttribute('aria-label', ribbon.title);
  return ribbon;
}

export function markActiveTab(tab: { active: boolean }, row: HTMLElement, subtitle: HTMLElement) {
  if (!tab.active) return;
  row.classList.add('active-tab');
  const label = document.createElement('small');
  label.className = 'active-tab-label';
  label.textContent = 'Active';
  label.title = 'Active in this window';
  subtitle.prepend(label, ' ');
}

export function buildTabRow(tab: Tab, { actions = [], onFocus, classPrefix = 'tabset' }: RowOptions = {}) {
  const row = document.createElement('div');
  row.className = `${classPrefix}-tab-row`;

  let title = tab.title;
  let subtitle = tab.url ?? '';
  if (isBlankTab(tab)) {
    const loading = hasPendingNavigation(tab);
    title = title?.trim() || (loading ? 'Loading…' : 'New Tab');
    const detail = loading ? 'Waiting for URL' : tab.url?.trim() || 'No URL';
    subtitle = Number.isInteger(tab.index) ? `Tab ${tab.index + 1} · ${detail}` : detail;
  } else if (isHttpTab(tab)) {
    try {
      const u = new URL(tab.url);
      subtitle = u.hostname.replace(/^www\./, '') + u.pathname + u.search + u.hash;
    } catch {
      /* keep raw */
    }
  }
  const shortSubtitle = subtitle.length > 38 ? subtitle.slice(0, 36) + '…' : subtitle;

  const meta = document.createElement('div');
  meta.className = 'tab-meta';
  const metaTitle = document.createElement('div');
  metaTitle.className = 'tab-meta-title';
  metaTitle.title = title || subtitle;
  metaTitle.textContent = title || shortSubtitle;
  const metaUrl = document.createElement('div');
  metaUrl.className = 'tab-meta-url';
  metaUrl.title = subtitle;
  metaUrl.textContent = shortSubtitle;
  markActiveTab(tab, row, metaUrl);
  meta.append(metaTitle, metaUrl);

  const focusBtn = document.createElement('button');
  focusBtn.className = 'focus-btn';
  focusBtn.title = 'Jump to tab';
  focusBtn.textContent = '↗';
  focusBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    onFocus?.(tab);
  });

  row.append(makeFavicon(tab.incognito ? null : tab.favIconUrl, { classPrefix }), meta, focusBtn);

  for (const action of actions) {
    const { label, className, title = '' } = action;
    const btn = document.createElement('button');
    btn.className = className;
    btn.textContent = label;
    if (title) btn.title = title;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      action.onClick?.({ tab, rowEl: row, event: e });
    });
    row.appendChild(btn);
  }

  row.addEventListener('click', () => onFocus?.(tab));
  return row;
}

export function buildFavicon(favIconUrl: string | null | undefined, options?: FaviconOptions) {
  return makeFavicon(favIconUrl, options);
}
