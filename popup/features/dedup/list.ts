import type { NodeState } from '@popup/ui/lists/keyed-list';
import type { Tab, WindowNames } from '@core/types';
import { duplicateKey } from '@core/duplicates';
import { byId } from '@popup/ui/elements';
import { buildTabGroup } from '@popup/ui/lists/tab-group';
import { renderKeyedList } from '@popup/ui/lists/keyed-list';
import { renderEmptyState } from '@popup/ui/empty-state';
import { handleAsync } from '@popup/ui/async';

type DuplicateGroup = [Tab, Tab, ...Tab[]];
export function initDuplicateList(actions: {
  focus: (tab: Tab) => void;
  closeGroup: (tabs: Tab[], button: HTMLButtonElement) => Promise<void>;
  closeTab: (tab: Tab, removeTabRow: () => void) => Promise<void>;
}) {
  const expandedGroups = new Set<string | null>();
  function buildDuplicateGroup(
    tabs: DuplicateGroup,
    windowNames: WindowNames,
    state: NodeState & { key: string | null },
  ) {
    const key = state.key;
    const first = tabs[0];
    return buildTabGroup(
      {
        classPrefix: 'dedup',
        title: first.cookieStoreId
          ? first.cookieStoreId + ' · ' + (first.title || first.url)
          : (first.title ?? ''),
        tabs,
        windowNames,
        removeGroupWhenSingle: true,
        onFocus: actions.focus,
        initiallyExpanded: expandedGroups.has(key),
        onExpandedChange: (expanded) => {
          if (expanded) expandedGroups.add(key);
          else expandedGroups.delete(key);
        },
        headerActions: [
          {
            label: '✕',
            className: 'close-tab-btn',
            title: 'Close all tabs in this duplicate group',
            opensDialog: true,
            onClick: handleAsync(({ event }) =>
              actions.closeGroup(tabs, event.currentTarget as HTMLButtonElement),
            ),
          },
        ],
        rowActions: (tab) => [
          {
            label: '✕',
            className: 'close-tab-btn',
            title: 'Close this tab',
            onClick: handleAsync(async ({ removeTabRow }) => {
              await actions.closeTab(tab, removeTabRow);
            }),
          },
        ],
      },
      state,
    );
  }

  return function render(groups: DuplicateGroup[], windowNames: WindowNames, filtered: boolean) {
    const list = byId('dupList');
    const badge = byId('dupBadge');

    if (!groups.length) {
      badge.style.display = 'none';
      const msg = filtered ? 'No duplicates in filtered domains' : 'No duplicate tabs!';
      renderEmptyState(list, { icon: '✓', title: msg, subtitle: 'All tabs are unique' });
      return;
    }

    badge.style.display = '';
    badge.textContent = String(groups.length);
    renderKeyedList(
      list,
      groups,
      (tabs) => duplicateKey(tabs[0]),
      (tabs, state) => buildDuplicateGroup(tabs, windowNames, state),
    );
  };
}
