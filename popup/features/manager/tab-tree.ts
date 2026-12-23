import type { ManagerModel } from './state.ts';
import type { Tab } from '@core/types';
import { buildTabTree, type TreeRow } from '@core/tab-tree';
import { windowHueForId } from '@core/windows';
import { buildExpandableGroup } from '@popup/ui/lists/expandable-group';
import { renderKeyedList, type NodeState } from '@popup/ui/lists/keyed-list';
import { reuseTabRow } from '@popup/ui/lists/tab-row';
import { formatTabCount } from '@popup/ui/stats';

export type TreeOptions = {
  filtered: boolean;
  collapsed: Set<number>;
  expandedWindows: Set<number>;
  renderRow: (tab: Tab, state: NodeState, extra?: unknown[]) => HTMLElement;
  onBranch: (tabs: Tab[]) => void;
};

type TreeView = { block?: HTMLElement; rows?: TreeRow[]; options?: TreeOptions };
type TreeRowState = NodeState & { index?: number };
type WindowState = NodeState & { icon?: HTMLElement; view?: TreeView };

function contextRow(tab: Tab) {
  const row = document.createElement('div');
  row.className = 'tree-context';
  row.title = row.textContent = 'Opened by ' + (tab.title || tab.url);
  return row;
}

function addBranchControls(
  row: HTMLElement,
  { tab, size }: TreeRow,
  collapsed: Set<number>,
  onToggle: (collapsed: boolean) => void,
  onBranch: () => void,
) {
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

  toggle.addEventListener('click', (event) => {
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
  actions.addEventListener('click', (event) => {
    event.stopPropagation();
    onBranch();
  });
  row.prepend(toggle);
  row.querySelector('.focus-btn')?.before(count, actions);
}

function renderWindow(rows: TreeRow[], options: TreeOptions, view: TreeView): HTMLElement {
  const { filtered, collapsed, renderRow } = options;
  const block = (view.block ??= document.createElement('div'));
  block.className = 'window-block tab-tree';
  const current = Object.assign(view, { rows, options });

  const visible = [];
  const levels: boolean[] = [];
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    if (!row) continue;
    const { tab, depth, size } = row;
    // A guide continues until the last sibling, even across nested branches.
    levels.length = Math.min(depth, 3);
    if (depth && depth <= 3) levels[depth - 1] = rows[index + size]?.depth === depth;
    visible.push({ ...row, index, guides: levels.slice() });
    // Filtering exposes every match, including descendants of folded rows.
    if (!filtered && collapsed.has(tab.id)) index += size - 1;
  }

  renderKeyedList(
    block,
    visible,
    (item) => item.tab.id,
    (item, state: TreeRowState) => {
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
        addBranchControls(
          row,
          item,
          collapsed,
          () => renderWindow(current.rows, current.options, view),
          () => {
            const start = state.index ?? index;
            current.options.onBranch(current.rows.slice(start, start + size).map((item) => item.tab));
          },
        );
      }
      return row;
    },
  );
  return block;
}

export function renderTabTree(
  list: HTMLElement,
  { allTabs, visibleTabs, windowContext }: ManagerModel,
  options: TreeOptions,
): void {
  const { windowNames, windowTabCounts } = windowContext;
  const { expandedWindows, filtered } = options;
  const tree = buildTabTree(allTabs, visibleTabs);
  const liveIds = new Set(allTabs.map((tab) => tab.id));
  for (const id of options.collapsed) {
    if (!liveIds.has(id)) options.collapsed.delete(id);
  }
  const liveWindows = new Set(allTabs.map((tab) => tab.windowId));
  for (const id of expandedWindows) {
    if (!liveWindows.has(id)) expandedWindows.delete(id);
  }

  const windows = [...windowNames.keys()].filter((id) => tree.has(id));

  function buildWindowGroup(windowId: number, state: WindowState) {
    const rows = tree.get(windowId) ?? [];
    const tabs = rows.filter((row) => !row.contextOnly).map((row) => row.tab);
    if (!state.icon) {
      state.icon = document.createElement('span');
      state.icon.className = 'manager-favicon tree-window-icon';
      state.icon.setAttribute('aria-hidden', 'true');
    }
    if (!filtered && !expandedWindows.has(windowId)) delete state.view;
    const group = buildExpandableGroup(
      {
        classPrefix: 'manager',
        title: (windowNames.get(windowId) ?? 'W?').replace('WINDOW', 'Window'),
        headerIcon: state.icon,
        items: rows,
        countLabel: formatTabCount(tabs.length, windowTabCounts.get(windowId) ?? tabs.length),
        // Expose all matches while filtering without altering the saved expansion.
        collapsible: !filtered,
        initiallyExpanded: expandedWindows.has(windowId),
        renderContent(list, items) {
          const block = renderWindow(items, options, (state.view ??= {}));
          if (block !== list.firstElementChild) list.replaceChildren(block);
        },
        onExpandedChange(expanded) {
          if (expanded) expandedWindows.add(windowId);
          else {
            expandedWindows.delete(windowId);
            group.querySelector('.manager-header')?.scrollIntoView({ block: 'nearest' });
          }
        },
      },
      state,
    );
    group.classList.add('tree-window');
    group.style.setProperty('--w-hue', String(windowHueForId(windowNames, windowId)));
    return group;
  }

  renderKeyedList(list, windows, (id) => 'window-' + id, buildWindowGroup);
}
