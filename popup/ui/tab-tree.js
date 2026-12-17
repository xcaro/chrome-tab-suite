import { buildTabTree } from '../../core/tab-tree.js';
import { windowHueForId } from '../../core/windows.js';
import { buildExpandableGroup } from './expandable-group.js';
import { formatTabCount } from './stats.js';

function contextRow(tab) {
  const row = document.createElement('div');
  row.className = 'tree-context';
  row.title = row.textContent = 'Opened by ' + (tab.title || tab.url);
  return row;
}

function addBranchControls(row, { tab, size }, collapsed, onToggle, onBranch) {
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'tree-toggle group-toggle';
  const count = document.createElement('span');
  count.className = 'manager-count';
  count.textContent = '+' + (size - 1);

  function update() {
    const folded = collapsed.has(tab.id);
    count.hidden = !folded;
    toggle.textContent = folded ? '▸' : '▾';
    toggle.setAttribute('aria-expanded', String(!folded));
    toggle.title = (folded ? 'Expand ' : 'Collapse ') + (tab.title || tab.url);
    toggle.setAttribute('aria-label', toggle.title);
  }

  toggle.addEventListener('click', event => {
    event.stopPropagation();
    if (collapsed.has(tab.id)) collapsed.delete(tab.id);
    else collapsed.add(tab.id);
    update();
    onToggle(collapsed.has(tab.id));
  });
  update();

  const actions = document.createElement('button');
  actions.type = 'button';
  actions.className = 'tab-group-btn tree-actions';
  actions.textContent = '…';
  actions.title = 'Branch actions (' + size + ' tabs)';
  actions.setAttribute('aria-label', actions.title);
  actions.setAttribute('aria-haspopup', 'dialog');
  actions.addEventListener('click', event => {
    event.stopPropagation();
    onBranch();
  });
  row.prepend(toggle);
  row.querySelector('.focus-btn').before(count, actions);
}

function renderWindow(rows, { filtered, collapsed, renderRow, onBranch }) {
  const block = document.createElement('div');
  block.className = 'window-block tab-tree';

  // A guide continues until the last sibling, even across nested branches.
  const levels = [];
  const guides = rows.map(({ depth, size }, index) => {
    levels.length = Math.min(depth, 3);
    if (depth && depth <= 3) levels[depth - 1] = rows[index + size]?.depth === depth;
    return levels.slice();
  });

  function renderRange(start, end) {
    const content = document.createDocumentFragment();
    for (let i = start; i < end; i++) {
      const { tab, depth, contextOnly, size } = rows[i];
      const row = contextOnly ? contextRow(tab) : renderRow(tab);
      row.dataset.index = i;
      row.style.setProperty('--tree-depth', guides[i].length);
      if (depth) {
        row.classList.add('tree-child');
        guides[i].forEach((continues, level) => {
          if (!continues) return;
          const line = document.createElement('span');
          line.className = 'tree-guide';
          line.style.setProperty('--level', level + 1);
          row.append(line);
        });
      }

      // A filter must expose every bulk action target, including folded matches.
      if (!filtered && size > 1) {
        const index = i;
        const after = index + size;
        addBranchControls(row, rows[index], collapsed, folded => {
          if (folded) {
            while (row.nextElementSibling && Number(row.nextElementSibling.dataset.index) < after) {
              row.nextElementSibling.remove();
            }
          } else {
            row.after(renderRange(index + 1, after));
          }
        }, () => onBranch(rows.slice(index, after).map(item => item.tab)));
        if (collapsed.has(tab.id)) i = after - 1;
      }
      content.append(row);
    }
    return content;
  }

  block.append(renderRange(0, rows.length));
  return block;
}

export function renderTabTree(list, { allTabs, visibleTabs, windowContext }, options) {
  const { windowNames, windowTabCounts } = windowContext;
  const { expandedWindows, treeWindowActions, filtered } = options;
  const tree = buildTabTree(allTabs, visibleTabs);
  const liveIds = new Set(allTabs.map(tab => tab.id));
  for (const id of options.collapsed) {
    if (!liveIds.has(id)) options.collapsed.delete(id);
  }
  const liveWindows = new Set(allTabs.map(tab => tab.windowId));
  for (const id of expandedWindows) {
    if (!liveWindows.has(id)) expandedWindows.delete(id);
  }

  const windows = [...windowNames.keys()].filter(id => tree.has(id));
  const toggleAll = document.createElement('button');
  const anyExpanded = () => windows.some(id => expandedWindows.has(id));
  function updateToggleAll() {
    toggleAll.textContent = anyExpanded() ? 'Collapse all' : 'Expand all';
  }

  function buildWindowGroup(windowId) {
    const rows = tree.get(windowId);
    const tabs = rows.filter(row => !row.contextOnly).map(row => row.tab);
    const icon = document.createElement('span');
    icon.className = 'manager-favicon tree-window-icon';
    icon.setAttribute('aria-hidden', 'true');
    const group = buildExpandableGroup({
      classPrefix: 'manager',
      title: windowNames.get(windowId).replace('WINDOW', 'Window'),
      headerIcon: icon,
      tabs,
      countLabel: formatTabCount(tabs.length, windowTabCounts.get(windowId)),
      // Expose all matches while filtering without altering the saved expansion.
      collapsible: !filtered,
      initiallyExpanded: expandedWindows.has(windowId),
      renderContent: () => renderWindow(rows, options),
      onExpandedChange(expanded) {
        if (expanded) expandedWindows.add(windowId);
        else {
          expandedWindows.delete(windowId);
          group.querySelector('.manager-header').scrollIntoView({ block: 'nearest' });
        }
        updateToggleAll();
      },
    });
    group.classList.add('tree-window');
    group.style.setProperty('--w-hue', windowHueForId(windowNames, windowId));
    return group;
  }

  if (!filtered && windows.length > 1) {
    toggleAll.type = 'button';
    toggleAll.className = 'merge-link';
    toggleAll.addEventListener('click', () => {
      const collapse = anyExpanded();
      for (const id of windows) {
        if (collapse) expandedWindows.delete(id);
        else expandedWindows.add(id);
      }
      list.replaceChildren(...windows.map(buildWindowGroup));
      updateToggleAll();
    });
    updateToggleAll();
    treeWindowActions.append(toggleAll);
  }
  list.replaceChildren(...windows.map(buildWindowGroup));
}
