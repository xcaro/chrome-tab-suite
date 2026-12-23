import type { Tab, Edge } from '@core/types';
import type { ManagerState, ManagerModel } from './state.ts';
import type { Action, RowClick, RowOptions } from '@popup/ui/lists/list-types';
import { RuntimeService } from '@platform';
import { byId } from '@popup/ui/elements';
import { sortedRoots } from '@application/manage-tabs';
import { groupTabsByWindow } from '@core/windows';
import { planTabEdgeMove } from '@core/tab-actions';
import { buildTabGroup } from '@popup/ui/lists/tab-group';
import { renderEmptyState } from '@popup/ui/empty-state';
import { renderKeyedList, type NodeState } from '@popup/ui/lists/keyed-list';
import { formatTabCount } from '@popup/ui/stats';
import { buildBookmarkRibbon, buildTabRow, reuseTabRow } from '@popup/ui/lists/tab-row';
import { renderTabTree, type TreeOptions } from './tab-tree.ts';

export type ManagerActions = {
  isBookmarked: (tab: Tab) => Promise<boolean>;
  onFocus: (tab: Tab) => void;
  onCloseTab: (tab: Tab, removeRow?: () => void) => void;
  onCloseGroup: (tabs: Tab[], root: string) => void;
  requestMove: (tabs: Tab[], root: string) => void;
  arrangeAtEdge: (tabs: Tab[], windowId: number, edge: Edge) => void;
  openBranchDialog: (tabs: Tab[]) => void;
};

type BookmarkState = NodeState & { bookmarkHeader?: Element; lookups?: Promise<boolean>[] };

export function initManagerList(
  manager: ManagerState,
  {
    isBookmarked,
    onFocus,
    onCloseTab,
    onCloseGroup,
    requestMove,
    arrangeAtEdge,
    openBranchDialog,
  }: ManagerActions,
): (model: ManagerModel) => void {
  const { expandedRoots, collapsedBranches, expandedWindows, arrangingWindows } = manager;
  const list = byId('closerList');
  const badge = byId('closerBadge');
  const label = byId('closerListLabel');

  function renderTabRow(tab: Tab, options: RowOptions, state: NodeState, extra: unknown[] = []) {
    const lookup = isBookmarked(tab);
    return reuseTabRow(
      state,
      tab,
      () => {
        const row = buildTabRow(tab, options);
        void lookup.then((bookmarked) => {
          if (bookmarked) row.appendChild(buildBookmarkRibbon());
        });
        return row;
      },
      [lookup, ...extra],
    );
  }

  function refreshGroupBookmarks(state: BookmarkState, header: Element, tabs: Tab[]) {
    const lookups = tabs.map(isBookmarked);
    if (
      state.bookmarkHeader === header &&
      lookups.length === state.lookups?.length &&
      lookups.every((lookup, i) => lookup === state.lookups?.[i])
    )
      return;
    state.bookmarkHeader = header;
    state.lookups = lookups;
    header.querySelector('.bookmark-ribbon')?.remove();
    void Promise.all(lookups).then((matches) => {
      if (state.lookups === lookups && matches.every(Boolean)) {
        header.appendChild(buildBookmarkRibbon('All tabs in this group are bookmarked'));
      }
    });
  }

  function closeRowAction(tab: Tab): Action<RowClick & { removeTabRow?: () => void }> {
    return {
      label: '✕',
      className: 'close-tab-btn',
      title: 'Close this tab',
      onClick: ({ removeTabRow }) => onCloseTab(tab, removeTabRow),
    };
  }

  function makeGroupActions(root: string, tabs: Tab[]) {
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

  function renderGrouped({ allTabs, tree, windowContext, onlyBlankTabs }: ManagerModel) {
    if (!tree) return;
    const { windowNames } = windowContext;
    const allByWindow = groupTabsByWindow(allTabs);

    renderKeyedList(
      list,
      sortedRoots(tree),
      (root) => 'domain-' + root,
      (root, state) => {
        const tabs = tree.get(root) ?? [];
        const byWindow = groupTabsByWindow(tabs);
        const winCount = byWindow.size;
        const group = buildTabGroup(
          {
            classPrefix: 'manager',
            title: root,
            tabs,
            countLabel: tabs.length > 1 ? `${tabs.length}` : '',
            headerActions: makeGroupActions(root, tabs),
            windowActions: (windowId, label) => {
              const targets = byWindow.get(windowId) ?? [];
              return (['left', 'right'] as const).map((edge) => {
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
            rowActions: (tab) => [closeRowAction(tab)],
            renderTabRow,
            windowNames,
            onFocus,
            collapsible: !onlyBlankTabs,
            initiallyExpanded: expandedRoots.has(root),
            onExpandedChange: (expanded) => {
              if (expanded) expandedRoots.add(root);
              else expandedRoots.delete(root);
            },
          },
          state,
        );

        if (tabs.length > 1) {
          const countEl = group.querySelector('.manager-count');
          let winBadge = group.querySelector<HTMLElement>('.win-count-badge');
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
      },
    );
  }

  function renderRows(model: ManagerModel) {
    const { treeView, filtered } = model;
    const renderRow: TreeOptions['renderRow'] = (tab, state, extra) =>
      renderTabRow(
        tab,
        {
          actions: [closeRowAction(tab)],
          onFocus,
          classPrefix: 'manager',
        },
        state,
        extra,
      );
    if (treeView) {
      renderTabTree(list, model, {
        filtered,
        collapsed: collapsedBranches,
        expandedWindows,
        renderRow,
        onBranch: openBranchDialog,
      });
    } else {
      renderKeyedList(list, model.visibleTabs, (tab) => tab.id, renderRow);
    }
  }

  return (model) => {
    const { treeView, visibleTabs, filtered, hasDomainFilter, onlyBlankTabs } = model;
    label.textContent = filtered
      ? 'Matched tabs'
      : visibleTabs.length < model.totalTabs
        ? 'Visible tabs'
        : 'All tabs';
    badge.style.display = model.totalTabs ? '' : 'none';
    badge.textContent = formatTabCount(visibleTabs.length, model.totalTabs);

    if (!visibleTabs.length) {
      if (!model.totalTabs) {
        return renderEmptyState(list, { title: 'No open tabs', subtitle: 'No tabs are currently open' });
      }
      if (hasDomainFilter && onlyBlankTabs) {
        return renderEmptyState(list, {
          title: 'Domain filters only match web tabs',
          subtitle:
            'Remove the domain filter to see blank tabs and ' + RuntimeService.browserName + ' pages.',
        });
      }
      return renderEmptyState(list, {
        title: filtered ? 'No matching tabs' : 'No tabs to display',
        subtitle: filtered
          ? 'No open tabs match the current filter'
          : 'Window totals include tabs with unsupported URLs.',
      });
    }
    if (treeView || hasDomainFilter) renderRows(model);
    else renderGrouped(model);
  };
}
