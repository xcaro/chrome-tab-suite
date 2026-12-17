/** @import { ManagerModel } from '../state/manager.js' */
/** @import { Tab } from '../../core/types.js' */
/** @import { TreeRow } from '../../core/tab-tree.js' */
/** @import { NodeState } from './keyed-list.js' */
/**
 * @typedef {object} TreeOptions
 * @property {boolean} filtered
 * @property {Set<number>} collapsed
 * @property {Set<number>} expandedWindows
 * @property {HTMLElement} treeWindowActions
 * @property {(tab: Tab, state: NodeState, extra?: unknown[]) => HTMLElement} renderRow
 * @property {(tabs: Tab[]) => void} onBranch
 */
/** @typedef {{ block?: HTMLElement, rows?: TreeRow[], options?: TreeOptions }} TreeView */

import { buildTabTree } from '../../core/tab-tree.js';
import { windowHueForId } from '../../core/windows.js';
import { buildExpandableGroup } from './expandable-group.js';
import { renderKeyedList } from './keyed-list.js';
import { reuseTabRow } from './tab-row.js';
import { formatTabCount } from './stats.js';

/** @param {Tab} tab */
function contextRow(tab) {
  const row = document.createElement('div');
  row.className = 'tree-context';
  row.title = row.textContent = 'Opened by ' + (tab.title || tab.url);
  return row;
}

/**
 * @param {HTMLElement} row
 * @param {TreeRow} item
 * @param {Set<number>} collapsed
 * @param {(collapsed: boolean) => void} onToggle
 * @param {() => void} onBranch
 */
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
  row.querySelector('.focus-btn')?.before(count, actions);
}

/**
 * @param {TreeRow[]} rows
 * @param {TreeOptions} options
 * @param {TreeView} view
 */
function renderWindow(rows, options, view) {
  const { filtered, collapsed, renderRow } = options;
  const block = view.block ??= document.createElement('div');
  block.className = 'window-block tab-tree';
  const current = Object.assign(view, { rows, options });

  const visible = [];
  /** @type {boolean[]} */
  const levels = [];
  for (let index = 0; index < rows.length; index++) {
    const { tab, depth, size } = rows[index];
    // A guide continues until the last sibling, even across nested branches.
    levels.length = Math.min(depth, 3);
    if (depth && depth <= 3) levels[depth - 1] = rows[index + size]?.depth === depth;
    visible.push({ ...rows[index], index, guides: levels.slice() });
    // Filtering exposes every match, including descendants of folded rows.
    if (!filtered && collapsed.has(tab.id)) index += size - 1;
  }

  renderKeyedList(block, visible, item => item.tab.id, (item, record) => {
    /** @type {NodeState & { index?: number }} */
    const state = record;
    const { tab, index, guides, contextOnly, size } = item;
    const branch = !filtered && size > 1;
    const extra = [contextOnly, branch ? size : 0, ...guides];
    const previous = state.node;
    const row = contextOnly
      ? reuseTabRow(state, tab, () => contextRow(tab), extra)
      : renderRow(tab, state, extra);
    state.index = index;
    if (previous === row) return row;
    row.style.setProperty('--tree-depth', String(guides.length));
    if (guides.length) row.classList.add('tree-child');
    guides.forEach((continues, level) => {
      if (!continues) return;
      const line = document.createElement('span');
      line.className = 'tree-guide';
      line.style.setProperty('--level', String(level + 1));
      row.append(line);
    });
    if (branch) {
      // The parent can survive a reorder or a change to a descendant. Resolve
      // the branch from the latest preorder, not the rows at creation time.
      addBranchControls(row, item, collapsed,
        () => renderWindow(current.rows, current.options, view),
        () => {
          const start = state.index ?? index;
          current.options.onBranch(current.rows.slice(start, start + size).map(item => item.tab));
        });
    }
    return row;
  });
  return block;
}

/**
 * @param {HTMLElement} list
 * @param {ManagerModel} model
 * @param {TreeOptions} options
 */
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
  const anyExpanded = () => windows.some(id => expandedWindows.has(id));
  function updateToggleAll() {
    const toggle = treeWindowActions.firstElementChild;
    if (toggle) toggle.textContent = anyExpanded() ? 'Collapse all' : 'Expand all';
  }

  /**
   * @param {number} windowId
   * @param {NodeState & { icon?: HTMLElement }} state
   */
  function buildWindowGroup(windowId, state) {
    const rows = tree.get(windowId) ?? [];
    const tabs = rows.filter(row => !row.contextOnly).map(row => row.tab);
    if (!state.icon) {
      state.icon = document.createElement('span');
      state.icon.className = 'manager-favicon tree-window-icon';
      state.icon.setAttribute('aria-hidden', 'true');
    }
    const group = buildExpandableGroup({
      classPrefix: 'manager',
      title: (windowNames.get(windowId) ?? 'W?').replace('WINDOW', 'Window'),
      headerIcon: state.icon,
      tabs,
      countLabel: formatTabCount(tabs.length, windowTabCounts.get(windowId) ?? tabs.length),
      // Expose all matches while filtering without altering the saved expansion.
      collapsible: !filtered,
      initiallyExpanded: expandedWindows.has(windowId),
      renderContent: view => renderWindow(rows, options, view),
      onExpandedChange(expanded) {
        if (expanded) expandedWindows.add(windowId);
        else {
          expandedWindows.delete(windowId);
          group.querySelector('.manager-header')?.scrollIntoView({ block: 'nearest' });
        }
        updateToggleAll();
      },
    }, state);
    group.classList.add('tree-window');
    group.style.setProperty('--w-hue', String(windowHueForId(windowNames, windowId)));
    return group;
  }

  function renderWindows() {
    renderKeyedList(list, windows, id => 'window-' + id, buildWindowGroup);
  }

  if (!filtered && windows.length > 1) {
    const toggleAll = /** @type {HTMLButtonElement | null} */ (treeWindowActions.firstElementChild)
      ?? document.createElement('button');
    toggleAll.type = 'button';
    toggleAll.className = 'merge-link';
    toggleAll.onclick = () => {
      const collapse = anyExpanded();
      for (const id of windows) {
        if (collapse) expandedWindows.delete(id);
        else expandedWindows.add(id);
      }
      renderWindows();
      updateToggleAll();
    };
    if (!treeWindowActions.firstElementChild) treeWindowActions.append(toggleAll);
    updateToggleAll();
  } else {
    treeWindowActions.replaceChildren();
  }
  renderWindows();
}
