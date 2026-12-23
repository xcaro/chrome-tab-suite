import type { ManagerState, ManagerModel } from './state.ts';
import { RuntimeService } from '@platform';
import { byId } from '@popup/ui/elements';
import { sortedRoots } from '@core/manager-model';
import { groupTabsByWindow } from '@core/windows';
import { buildTabGroup } from '@popup/ui/lists/tab-group';
import { renderEmptyState } from '@popup/ui/empty-state';
import { renderKeyedList } from '@popup/ui/lists/keyed-list';
import { formatTabCount } from '@popup/ui/stats';
import { renderTabTree, type TreeOptions } from './tab-tree.ts';

import { createBookmarkRenderer } from './bookmarks.ts';
import { createGroupActions, type ManagerActions } from './group-actions.ts';

export function initManagerList(
  manager: ManagerState,
  actions: ManagerActions,
): (model: ManagerModel) => void {
  const { expandedRoots, collapsedBranches, expandedWindows, arrangingWindows } = manager;
  const { isBookmarked, onFocus, openBranchDialog } = actions;
  const { renderTabRow, refreshGroupBookmarks } = createBookmarkRenderer(isBookmarked);
  const { closeRowAction, makeGroupActions, windowActions } = createGroupActions(actions, arrangingWindows);
  const list = byId('closerList');
  const badge = byId('closerBadge');
  const label = byId('closerListLabel');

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
            windowActions: windowActions(root, byWindow, allByWindow),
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
