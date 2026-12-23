import type { Tab, Edge } from '@core/types';
import type { Action, RowClick } from '@popup/ui/lists/list-types';
import { planTabEdgeMove } from '@core/tab-actions';

export type ManagerActions = {
  isBookmarked: (tab: Tab) => Promise<boolean>;
  onFocus: (tab: Tab) => void;
  onCloseTab: (tab: Tab, removeRow?: () => void) => void;
  onCloseGroup: (tabs: Tab[], root: string) => void;
  requestMove: (tabs: Tab[], root: string) => void;
  arrangeAtEdge: (tabs: Tab[], windowId: number, edge: Edge) => void;
  openBranchDialog: (tabs: Tab[]) => void;
};

export function createGroupActions(
  { onCloseTab, onCloseGroup, requestMove, arrangeAtEdge }: ManagerActions,
  arrangingWindows: ReadonlySet<number>,
) {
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

  function windowActions(root: string, byWindow: Map<number, Tab[]>, allByWindow: Map<number, Tab[]>) {
    return (windowId: number, label: string) => {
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
    };
  }
  return { closeRowAction, makeGroupActions, windowActions };
}
