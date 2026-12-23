import type { Tab } from '@core/types';
import type { RowOptions } from '@popup/ui/lists/list-types';
import type { NodeState } from '@popup/ui/lists/keyed-list';
import { buildBookmarkRibbon, buildTabRow, reuseTabRow } from '@popup/ui/lists/tab-row';

type BookmarkState = NodeState & { bookmarkHeader?: Element; lookups?: Promise<boolean>[] };

export function createBookmarkRenderer(isBookmarked: (tab: Tab) => Promise<boolean>) {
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

  return { renderTabRow, refreshGroupBookmarks };
}
