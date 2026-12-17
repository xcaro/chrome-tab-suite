/** @import { Recommendation } from '../../application/recommend-tabs.js' */

import { buildBookmarkRibbon, markActiveTab } from './tab-row.js';

const accessTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/**
 * @param {Recommendation} item
 * @param {boolean} expanded
 * @param {(id: number) => void} onFocus
 */
function buildChildren(item, expanded, onFocus) {
  const details = document.createElement('details');
  details.className = 'recommendation-children';
  details.dataset.parentId = String(item.id);
  details.open = expanded;
  const summary = document.createElement('summary');
  const count = item.children.length;
  summary.textContent = `${count} open ${count === 1 ? 'tab' : 'tabs'} from this search`;
  const list = document.createElement('ul');
  for (const child of item.children) {
    const entry = document.createElement('li');
    const jump = document.createElement('button');
    jump.type = 'button';
    jump.className = 'tab-meta-title';
    jump.title = `Jump to ${child.title}`;
    jump.textContent = child.title;
    jump.addEventListener('click', () => onFocus(child.id));
    const meta = document.createElement('span');
    let lastActive = 'Last access unknown';
    if (child.lastAccessed) {
      const days = Math.floor((Date.now() - child.lastAccessed) / 86_400_000);
      lastActive = days < 1 ? 'Active in the last day' : `Last active ${days} ${days === 1 ? 'day' : 'days'} ago`;
      meta.title = accessTime.format(child.lastAccessed);
    }
    meta.textContent = `${child.host} · ${lastActive}`;
    markActiveTab(child, entry, meta);
    entry.append(jump, meta);
    list.appendChild(entry);
  }
  details.append(summary, list);
  return details;
}

/**
 * @param {Recommendation} item
 * @param {boolean} checked
 * @param {object} options
 * @param {(checked: boolean) => void} options.onChange
 * @param {() => void} options.onClose
 * @param {(id: number) => void} options.onFocus
 * @param {boolean} options.childrenExpanded
 */
export function buildRecommendationRow(item, checked, { onChange, onClose, onFocus, childrenExpanded }) {
  const row = document.createElement('div');
  row.className = 'tabset-tab-row';

  const selection = document.createElement('label');
  selection.className = 'check-row recommendation-selection';
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = checked;
  checkbox.addEventListener('change', () => onChange(checkbox.checked));
  selection.appendChild(checkbox);

  const meta = document.createElement('span');
  meta.className = 'tab-meta';
  const title = document.createElement('span');
  title.className = 'tab-meta-title';
  title.id = `recommendation-title-${item.id}`;
  title.textContent = item.title || item.url;
  title.title = title.textContent;
  checkbox.setAttribute('aria-labelledby', title.id);

  meta.appendChild(title);
  if (item.title && item.title !== item.url) {
    const url = document.createElement('span');
    url.className = 'tab-meta-url';
    url.title = url.textContent = item.url;
    meta.appendChild(url);
  }

  const location = [item.windowLabel, item.tabPosition && `Tab ${item.tabPosition}`].filter(Boolean).join(' · ');
  const details = document.createElement('span');
  details.className = 'recommendation-details';
  details.id = `recommendation-reason-${item.id}`;
  const reason = document.createElement('span');
  reason.className = 'recommendation-reason';
  reason.dataset.priority = String(item.priority);
  reason.textContent = `${item.tier} · ${item.reason}`;
  details.appendChild(reason);
  if (location) details.append(` · ${location}`);
  checkbox.setAttribute('aria-describedby', details.id);
  if (item.bookmarked) {
    const ribbon = buildBookmarkRibbon();
    ribbon.id = `recommendation-bookmark-${item.id}`;
    checkbox.setAttribute('aria-describedby', `${details.id} ${ribbon.id}`);
    row.classList.add('has-bookmark');
    row.appendChild(ribbon);
  }
  meta.appendChild(details);

  const tabLabel = location ? `${title.textContent} · ${location}` : title.textContent;

  const jump = document.createElement('button');
  jump.type = 'button';
  jump.className = 'focus-btn';
  jump.textContent = '↗';
  jump.title = 'Jump to tab';
  jump.setAttribute('aria-label', `Jump to ${tabLabel}`);
  jump.addEventListener('click', () => onFocus(item.id));

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'close-tab-btn';
  close.textContent = '✕';
  close.title = 'Close this tab';
  close.setAttribute('aria-label', `Close ${tabLabel}`);
  close.addEventListener('click', onClose);

  selection.appendChild(meta);
  row.append(selection, jump, close);
  if (item.children.length) {
    row.classList.add('has-children');
    row.appendChild(buildChildren(item, childrenExpanded, onFocus));
  }
  return { row, checkbox };
}
