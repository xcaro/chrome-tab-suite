// =============================================================
// popup/ui/expandable-group.js
// =============================================================

import { windowHueForId } from '../../core/windows.js';
import { buildFavicon, buildTabRow } from './tab-row.js';

function buildActionButton(action, context) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = action.className;
  btn.textContent = action.label;
  btn.disabled = Boolean(action.disabled);
  if (action.title) {
    btn.title = action.title;
    btn.setAttribute('aria-label', action.title);
  }
  btn.addEventListener('click', event => {
    event.stopPropagation();
    action.onClick?.({ ...context, event });
  });
  return btn;
}

export function buildExpandableGroup({
  title,
  tabs,
  countLabel = `×${tabs.length}`,
  headerActions = [],
  windowActions,
  headerIcon,
  renderContent,
  collapsible = true,
  renderTabRow = buildTabRow,
  rowActions = () => [],
  removeGroupWhenSingle = false,
  windowNames,
  onFocus,
  initiallyExpanded = false,
  onExpandedChange,
  classPrefix = 'tabset',
} = {}) {
  const group    = document.createElement('div'); group.className = `${classPrefix}-group`;
  const header   = document.createElement('div'); header.className = `${classPrefix}-header`;
  const titleEl  = document.createElement('div'); titleEl.className = `${classPrefix}-title`;
  const countEl  = document.createElement('div'); countEl.className = `${classPrefix}-count`;
  const chevron = document.createElement('button');
  chevron.type = 'button';
  chevron.className = `${classPrefix}-chevron group-toggle`;
  chevron.setAttribute('aria-label', `Toggle ${title ?? tabs[0]?.title ?? 'tab group'}`);
  const tabList  = document.createElement('div'); tabList.className = `${classPrefix}-tab-list`;

  titleEl.title = titleEl.textContent = title ?? tabs[0]?.title ?? '';
  countEl.textContent = countLabel;
  header.append(headerIcon ?? buildFavicon(tabs.find(t => !t.incognito && t.favIconUrl)?.favIconUrl ?? null, { classPrefix }), titleEl, countEl);

  for (const action of headerActions) {
    header.appendChild(buildActionButton(action, { tabs, groupEl: group }));
  }
  if (collapsible) header.appendChild(chevron);

  const showDividers = windowNames && new Set(tabs.map(t => t.windowId)).size > 0;
  let tabCount = tabs.length;
  let rendered = false;

  function removeTabRow(row) {
    tabCount--;
    if (tabCount === 0 || (removeGroupWhenSingle && tabCount === 1)) group.remove();
    else {
      row.remove();
      countEl.textContent = tabCount > 1 ? `${tabCount}` : '';
    }
  }

  function renderRows() {
    if (rendered) return;
    rendered = true;
    if (renderContent) {
      tabList.appendChild(renderContent());
      return;
    }

    let lastWindowId = null;
    let windowBlock  = null;

    tabs.forEach(tab => {
      if (showDividers && tab.windowId !== lastWindowId) {
        const hue   = windowHueForId(windowNames, tab.windowId);
        const label = windowNames.get(tab.windowId) ?? 'W?';

        const divider = document.createElement('div');
        divider.className   = 'window-divider';
        divider.textContent = label;
        divider.style.setProperty('--w-hue', hue);
        if (windowActions) {
          for (const action of windowActions(tab.windowId, label)) {
            divider.appendChild(buildActionButton(action));
          }
        }

        windowBlock = document.createElement('div');
        windowBlock.className = 'window-block';
        windowBlock.style.setProperty('--w-hue', hue);

        tabList.append(divider, windowBlock);
        lastWindowId = tab.windowId;
      }

      const parent = windowBlock ?? tabList;
      let row;
      const actions = rowActions(tab).map(action => ({
        ...action,
        onClick: ctx => action.onClick?.({ ...ctx, groupEl: group, countEl, removeTabRow: () => removeTabRow(row) }),
      }));
      row = renderTabRow(tab, { actions, onFocus, classPrefix });
      parent.appendChild(row);
    });
  }

  let expanded = !collapsible || initiallyExpanded;
  function updateExpanded() {
    if (expanded) renderRows();
    tabList.classList.toggle('open', expanded);
    chevron.textContent = expanded ? '▾' : '▸';
    chevron.setAttribute('aria-expanded', String(expanded));
    header.classList.toggle('expanded', expanded);
  }

  updateExpanded();
  if (collapsible) {
    header.addEventListener('click', () => {
      expanded = !expanded;
      updateExpanded();
      onExpandedChange?.(expanded);
    });
  }

  group.append(header, tabList);
  return group;
}
