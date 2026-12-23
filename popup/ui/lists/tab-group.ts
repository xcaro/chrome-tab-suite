import type { Tab } from '@core/types';
import type { Action, GroupRowClick, TabGroup, RowOptions } from './list-types.d.ts';
import type { NodeState } from './keyed-list.ts';
import { buildExpandableGroup } from './expandable-group.ts';
import { buildTabRow, reuseTabRow } from './tab-row.ts';
import { renderSections } from './window-sections.ts';

type RowState = NodeState & {
  current?: {
    tab: Tab;
    actions: Action<GroupRowClick>[];
    focus: TabGroup['onFocus'];
    countEl: HTMLElement;
    removeTabRow: (row: HTMLElement) => void;
  };
};

export function buildTabGroup(options: TabGroup, record: NodeState = {}) {
  const { tabs, headerActions = [] } = options;
  return buildExpandableGroup(
    {
      ...options,
      items: tabs,
      title: options.title ?? tabs[0]?.title ?? '',
      iconUrl: tabs.find((tab) => !tab.incognito && tab.favIconUrl)?.favIconUrl,
      headerActions: headerActions.map((action) => ({
        ...action,
        onClick: (ctx) => action.onClick?.({ ...ctx, tabs }),
      })),
      renderContent(list, items, { groupEl, countEl }) {
        let remaining = items.length;
        function removeTabRow(row: HTMLElement) {
          if (!groupEl.contains(row)) return;
          remaining--;
          if (!remaining || (options.removeGroupWhenSingle && remaining === 1)) groupEl.remove();
          else {
            row.remove();
            countEl.textContent = remaining > 1 ? String(remaining) : '';
          }
        }
        renderSections(list, options, (tab, rowState: RowState) => {
          // A memoized row's handlers must read the latest action targets.
          const actions = options.rowActions?.(tab) ?? [];
          rowState.current = { tab, actions, focus: options.onFocus, countEl, removeTabRow };
          const handlers: RowOptions = {
            onFocus: () => rowState.current?.focus?.(rowState.current.tab),
            actions: actions.map((action, i) => ({
              ...action,
              onClick: (ctx) =>
                rowState.current?.actions[i]?.onClick?.({
                  ...ctx,
                  tab: rowState.current.tab,
                  groupEl,
                  countEl: rowState.current.countEl,
                  removeTabRow: () => rowState.current?.removeTabRow(ctx.rowEl),
                }),
            })),
          };
          if (options.classPrefix !== undefined) handlers.classPrefix = options.classPrefix;
          if (options.renderTabRow) return options.renderTabRow(tab, handlers, rowState);
          return reuseTabRow(rowState, tab, () => buildTabRow(tab, handlers));
        });
      },
    },
    record,
  );
}
