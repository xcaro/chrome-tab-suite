/** @import { Tab } from '@core/types' */
/** @import { NodeState } from './keyed-list.ts' */
/** @import { RowOptions } from './list-types.js' */
/** @typedef {{ classPrefix?: string }} FaviconOptions */

// =============================================================
// popup/ui/tab-row.js
// =============================================================

import { hasPendingNavigation } from '@core/tab-actions';
import { isBlankTab, isHttpTab } from '@core/urls';
import { memoizeNode } from './keyed-list.ts';

// The position is only displayed for blank tabs. Other rows can move without
// replacing the buttons that focus or close this page.
/**
 * @param {NodeState} state
 * @param {Tab} tab
 * @param {() => HTMLElement} create
 * @param {unknown[]} [extra]
 */
export function reuseTabRow(state, tab, create, extra = []) {
  return memoizeNode(state, [
    tab.id, tab.windowId, tab.url, tab.title, tab.active, tab.incognito, tab.favIconUrl,
    isBlankTab(tab) && tab.index, hasPendingNavigation(tab), ...extra,
  ], create);
}

/**
 * @param {string | null | undefined} favIconUrl
 * @param {FaviconOptions} [options]
 */
function makeFavicon(favIconUrl, { classPrefix = 'tabset' } = {}) {
  const fallback = () => {
    const el = document.createElement('span');
    el.textContent = '🌐';
    el.style.cssText = 'font-size:12px;flex-shrink:0';
    return el;
  };

  // Chrome reports blocked chrome:// images before the error handler can run.
  if (!favIconUrl || /^chrome:/i.test(favIconUrl)) return fallback();

  /**
   * @param {string} src
   * @param {() => HTMLElement} onError
   */
  const makeImg = (src, onError) => {
    const img = document.createElement('img');
    img.className = `${classPrefix}-favicon`;
    img.src = src;
    img.addEventListener('error', () => { if (img.parentNode) img.replaceWith(onError()); });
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

/**
 * @param {{ active: boolean }} tab
 * @param {HTMLElement} row
 * @param {HTMLElement} subtitle
 */
export function markActiveTab(tab, row, subtitle) {
  if (!tab.active) return;
  row.classList.add('active-tab');
  const label = document.createElement('small');
  label.className = 'active-tab-label';
  label.textContent = 'Active';
  label.title = 'Active in this window';
  subtitle.prepend(label, ' ');
}

/**
 * @param {Tab} tab
 * @param {RowOptions} [options]
 */
export function buildTabRow(tab, { actions = [], onFocus, classPrefix = 'tabset' } = {}) {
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
    } catch { /* keep raw */ }
  }
  const shortSubtitle = subtitle.length > 38 ? subtitle.slice(0, 36) + '…' : subtitle;

  const meta      = document.createElement('div'); meta.className = 'tab-meta';
  const metaTitle = document.createElement('div'); metaTitle.className = 'tab-meta-title';
  metaTitle.title = title || subtitle; metaTitle.textContent = title || shortSubtitle;
  const metaUrl   = document.createElement('div'); metaUrl.className = 'tab-meta-url';
  metaUrl.title = subtitle; metaUrl.textContent = shortSubtitle;
  markActiveTab(tab, row, metaUrl);
  meta.append(metaTitle, metaUrl);

  const focusBtn     = document.createElement('button');
  focusBtn.className = 'focus-btn'; focusBtn.title = 'Jump to tab'; focusBtn.textContent = '↗';
  focusBtn.addEventListener('click', async e => { e.stopPropagation(); await onFocus?.(tab); });

  row.append(makeFavicon(tab.incognito ? null : tab.favIconUrl, { classPrefix }), meta, focusBtn);

  for (const action of actions) {
    const { label, className, title = '' } = action;
    const btn = document.createElement('button');
    btn.className = className; btn.textContent = label;
    if (title) btn.title = title;
    btn.addEventListener('click', e => {
      e.stopPropagation();
      action.onClick?.({ tab, rowEl: row, event: e });
    });
    row.appendChild(btn);
  }

  row.addEventListener('click', () => onFocus?.(tab));
  return row;
}

/**
 * @param {string | null | undefined} favIconUrl
 * @param {FaviconOptions} [options]
 */
export function buildFavicon(favIconUrl, options) {
  return makeFavicon(favIconUrl, options);
}
