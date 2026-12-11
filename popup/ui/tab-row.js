// =============================================================
// popup/ui/tab-row.js
// =============================================================

function makeFavicon(favIconUrl, { classPrefix = 'tabset' } = {}) {
  const fallback = () => {
    const el = document.createElement('span');
    el.textContent = '🌐';
    el.style.cssText = 'font-size:12px;flex-shrink:0';
    return el;
  };

  if (!favIconUrl) return fallback();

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

export function markActiveTab(tab, row, subtitle) {
  if (!tab.active) return;
  row.classList.add('active-tab');
  const label = document.createElement('small');
  label.className = 'active-tab-label';
  label.textContent = 'Active';
  label.title = 'Active in this window';
  subtitle.prepend(label, ' ');
}

export function buildTabRow(tab, { actions = [], onFocus, classPrefix = 'tabset' } = {}) {
  const row = document.createElement('div');
  row.className = `${classPrefix}-tab-row`;

  let displayUrl = tab.url;
  let fullUrl    = tab.url;
  try {
    const u    = new URL(tab.url);
    fullUrl    = u.hostname.replace(/^www\./, '') + u.pathname + u.search + u.hash;
    displayUrl = fullUrl.length > 38 ? fullUrl.slice(0, 36) + '…' : fullUrl;
  } catch { /* keep raw */ }

  const meta      = document.createElement('div'); meta.className = 'tab-meta';
  const metaTitle = document.createElement('div'); metaTitle.className = 'tab-meta-title';
  metaTitle.title = tab.title || fullUrl; metaTitle.textContent = tab.title || displayUrl;
  const metaUrl   = document.createElement('div'); metaUrl.className = 'tab-meta-url';
  metaUrl.title = fullUrl; metaUrl.textContent = displayUrl;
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

export function buildFavicon(favIconUrl, options) {
  return makeFavicon(favIconUrl, options);
}
