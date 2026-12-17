/** @import { TreeOptions } from './tab-tree.js' */
/** @import { Tab, Edge } from '../../core/types.js' */
/** @import { ManagerState, ManagerModel } from '../state/manager.js' */
/** @import { NodeState } from './keyed-list.js' */
/** @import { Action, RowClick, RowOptions } from './list-types.js' */
/**
 * @typedef {object} ManagerActions
 * @property {(tab: Tab) => Promise<boolean>} isBookmarked
 * @property {(tab: Tab) => void} onFocus
 * @property {(tab: Tab, removeRow?: () => void) => void} onCloseTab
 * @property {(tabs: Tab[], root: string) => void} onCloseGroup
 * @property {(tabs: Tab[], root: string) => void} requestMove
 * @property {(tabs: Tab[], windowId: number, edge: Edge) => void} arrangeAtEdge
 * @property {(tabs: Tab[]) => void} openBranchDialog
 */

import { byId } from './elements.js';
import { sortedRoots } from '../../application/manage-tabs.js';
import { groupTabsByWindow } from '../../core/windows.js';
import { planTabEdgeMove } from '../../core/tab-actions.js';
import { buildExpandableGroup } from './expandable-group.js';
import { renderEmptyState } from './empty-state.js';
import { renderKeyedList } from './keyed-list.js';
import { formatTabCount } from './stats.js';
import { buildBookmarkRibbon, buildTabRow, reuseTabRow } from './tab-row.js';
import { renderTabTree } from './tab-tree.js';

/**
 * @param {ManagerState} manager
 * @param {ManagerActions} actions
 * @returns {(model: ManagerModel) => void}
 */
export function initManagerList(manager, {
  isBookmarked, onFocus, onCloseTab, onCloseGroup, requestMove, arrangeAtEdge, openBranchDialog,
}) {
  const { expandedRoots, collapsedBranches, expandedWindows, arrangingWindows } = manager;
  const treeWindowActions = byId('treeWindowActions');
  const list = byId('closerList');
  const badge = byId('closerBadge');
  const label = byId('closerListLabel');

  /**
   * @param {Tab} tab
   * @param {RowOptions} options
   * @param {NodeState} state
   * @param {unknown[]} [extra]
   */
  function renderTabRow(tab, options, state, extra = []) {
    const lookup = isBookmarked(tab);
    return reuseTabRow(state, tab, () => {
      const row = buildTabRow(tab, options);
      lookup.then(bookmarked => {
        if (bookmarked) row.appendChild(buildBookmarkRibbon());
      });
      return row;
    }, [lookup, ...extra]);
  }

  /**
   * @param {NodeState & { bookmarkHeader?: Element, lookups?: Promise<boolean>[] }} state
   * @param {Element} header
   * @param {Tab[]} tabs
   */
  function refreshGroupBookmarks(state, header, tabs) {
    const lookups = tabs.map(isBookmarked);
    if (state.bookmarkHeader === header && lookups.length === state.lookups?.length
        && lookups.every((lookup, i) => lookup === state.lookups?.[i])) return;
    state.bookmarkHeader = header;
    state.lookups = lookups;
    header.querySelector('.bookmark-ribbon')?.remove();
    Promise.all(lookups).then(matches => {
      if (state.lookups === lookups && matches.every(Boolean)) {
        header.appendChild(buildBookmarkRibbon('All tabs in this group are bookmarked'));
      }
    });
  }

  /**
   * @param {Tab} tab
   * @returns {Action<RowClick & { removeTabRow?: () => void }>}
   */
  function closeRowAction(tab) {
    return {
      label: '✕', className: 'close-tab-btn', title: 'Close this tab',
      onClick: ({ removeTabRow }) => onCloseTab(tab, removeTabRow),
    };
  }

  /**
   * @param {string} root
   * @param {Tab[]} tabs
   */
  function makeGroupActions(root, tabs) {
    const actions = [];
    if (tabs.length > 1) {
      actions.push({
        label: '⧉',
        className: 'tab-group-btn',
        title: `Move tabs from "${root}" to a new window`,
        onClick: () => requestMove(tabs, root),
      });
    }

    actions.push({
      label: '✕',
      className: 'tab-group-btn',
      title: `Close all tabs in "${root}"`,
      opensDialog: true,
      onClick: () => onCloseGroup(tabs, root),
    });

    return actions;
  }

  /** @param {ManagerModel} model */
  function renderGrouped({ allTabs, tree, windowContext, onlyBlankTabs }) {
    if (!tree) return;
    const { windowNames } = windowContext;
    const allByWindow = groupTabsByWindow(allTabs);

    renderKeyedList(list, sortedRoots(tree), root => 'domain-' + root, (root, state) => {
      const tabs = tree.get(root) ?? [];
      const byWindow = groupTabsByWindow(tabs);
      const winCount = byWindow.size;
      const group = buildExpandableGroup({
        classPrefix: 'manager',
        title: root,
        tabs,
        countLabel: tabs.length > 1 ? `${tabs.length}` : '',
        headerActions: makeGroupActions(root, tabs),
        windowActions: (windowId, label) => {
          const targets = byWindow.get(windowId) ?? [];
          return /** @type {const} */ (['left', 'right']).map(edge => {
            const plan = planTabEdgeMove(targets, allByWindow.get(windowId) ?? [], edge);
            return {
              label: edge === 'left' ? '⇤' : '⇥',
              className: 'window-edge-btn',
              title: `Move unpinned tabs from "${root}" to the ${edge} edge of ${label}`,
              disabled: arrangingWindows.has(windowId) || !plan.ids.length,
              onClick: () => arrangeAtEdge(targets, windowId, edge),
            };
          });
        },
        rowActions: tab => [closeRowAction(tab)],
        renderTabRow,
        windowNames,
        onFocus,
        collapsible: !onlyBlankTabs,
        initiallyExpanded: expandedRoots.has(root),
        onExpandedChange: expanded => {
          if (expanded) expandedRoots.add(root);
          else expandedRoots.delete(root);
        },
      }, state);

      if (tabs.length > 1) {
        const countEl = group.querySelector('.manager-count');
        let winBadge = /** @type {HTMLElement | null} */ (group.querySelector('.win-count-badge'));
        if (!winBadge) {
          winBadge = document.createElement('span');
          winBadge.className = 'manager-count win-count-badge';
          countEl?.after(winBadge);
        }
        if (winBadge.textContent !== `${winCount}w`) {
          winBadge.textContent = `${winCount}w`;
          winBadge.title = `${winCount} window${winCount > 1 ? 's' : ''}`;
        }
      }

      if (group.firstElementChild) refreshGroupBookmarks(state, group.firstElementChild, tabs);
      return group;
    });
  }

  /** @param {ManagerModel} model */
  function renderRows(model) {
    const { treeView, filtered } = model;
    /** @type {TreeOptions['renderRow']} */
    const renderRow = (tab, state, extra) => renderTabRow(tab, {
      actions: [closeRowAction(tab)],
      onFocus,
      classPrefix: 'manager',
    }, state, extra);
    if (treeView) {
      renderTabTree(list, model, {
        filtered, collapsed: collapsedBranches, expandedWindows, treeWindowActions,
        renderRow, onBranch: openBranchDialog,
      });
    } else {
      renderKeyedList(list, model.visibleTabs, tab => tab.id, renderRow);
    }
  }

  return model => {
    const { treeView, visibleTabs, filtered, hasDomainFilter, onlyBlankTabs } = model;
    if (!treeView || !visibleTabs.length) treeWindowActions.replaceChildren();
    label.textContent = filtered ? 'Matched tabs'
      : visibleTabs.length < model.totalTabs ? 'Visible tabs' : 'All tabs';
    badge.style.display = model.totalTabs ? '' : 'none';
    badge.textContent = formatTabCount(visibleTabs.length, model.totalTabs);

    if (!visibleTabs.length) {
      if (!model.totalTabs) {
        return renderEmptyState(list, { title: 'No open tabs', subtitle: 'No tabs are currently open' });
      }
      if (hasDomainFilter && onlyBlankTabs) {
        return renderEmptyState(list, {
          title: 'Domain filters only match web tabs',
          subtitle: 'Remove the domain filter to see blank tabs and Chrome pages.',
        });
      }
      return renderEmptyState(list, {
        title: filtered ? 'No matching tabs' : 'No tabs to display',
        subtitle: filtered ? 'No open tabs match the current filter' : 'Window totals include tabs with unsupported URLs.',
      });
    }
    if (treeView || hasDomainFilter) renderRows(model);
    else renderGrouped(model);
  };
}
