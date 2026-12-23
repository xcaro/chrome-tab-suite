import { handleAsync } from '@popup/ui/async';
import type { FilterState } from '@core/types';
import type { TabSnapshot } from '@popup/state/live-tab-refresh';
import type { Recommendation } from '@application/recommend-tabs';
import type { RecommendationsView } from '@platform/contracts';
import type { ReviewResult } from '@platform/command-types';
import { byId } from '@popup/ui/elements';
import { reconcileSelection } from './state.ts';
import { scanRecommendations } from '@application/recommend-tabs';
import { reviewTabs } from '@popup/commands';
import { createDomainFilter } from '@popup/ui/domain-filter';
import { initRecommendationList } from './list.ts';
import { initConfirmation, type Confirmation } from './confirm-dialog.ts';

function formatResult({
  closed,
  skipped,
  failed,
  saved,
  saveSkipped,
  saveFailed,
  revalidationFailed,
}: ReviewResult) {
  const closeResult = `Closed ${closed} · Skipped ${skipped} after revalidation · Failed to close ${failed}`;
  if (saved === undefined) return closeResult;

  const saveResult = `Saved ${saved} · Duplicate saves skipped ${saveSkipped} · Failed to save ${saveFailed}`;
  return `${saveResult}. ${closeResult}.${revalidationFailed ? ' Could not refresh tabs after saving.' : ''}`;
}

export function init(
  filterState: FilterState,
  snapshot: TabSnapshot,
  getView: () => RecommendationsView = () => 'priority',
) {
  const list = byId('recommendationsList');
  const exclusionNotice = byId('recommendationsExclusionNotice');
  const hiddenCountLabel = byId('recommendationsHiddenCount');
  const refresh = byId('recommendationsRefresh');
  const close = byId('recommendationsClose');
  const save = byId('recommendationsSave');
  const count = byId('recommendationsSelection');
  const status = byId('recommendationsResult');
  let selected = new Map<number, Recommendation>();
  const confirmation = initConfirmation(finishReview);
  const listView = initRecommendationList({
    isSelected: (id) => selected.has(id),
    onSelect(item, checked) {
      if (checked) selected.set(item.id, item);
      else selected.delete(item.id);
      updateControls();
    },
    onClose: (item) => requestConfirmation(false, item),
  });
  let working = false;
  let scanVersion = 0;
  let rendered: string | null = null;

  const domainFilter = createDomainFilter({
    tagsEl: byId('recommendationsDomainTags'),
    inputEl: byId('recommendationsDomainInput'),
    addBtn: byId('recommendationsAddDomainBtn'),
    filterState,
    onChange: handleAsync(render),
  });

  function updateControls() {
    count.textContent = `${selected.size} selected`;
    refresh.disabled = working;
    close.disabled = save.disabled = working || !selected.size;
    list.inert = working;
  }

  function showCandidates(view: RecommendationsView, next: Recommendation[], emptyTitle: string) {
    selected = reconcileSelection(selected, next);
    listView.showCandidates(view, next, emptyTitle);
    updateControls();
  }

  async function render() {
    domainFilter.render();
    if (confirmation.pending || working || !snapshot.current) return;
    const version = ++scanVersion;
    const view = getView();
    try {
      const { items, hiddenCount } = await scanRecommendations(
        filterState,
        snapshot.current.tabs,
        snapshot.bookmarks,
      );
      if (version !== scanVersion || confirmation.pending || working) return;
      const filtered = filterState.hasFilters();
      const key = JSON.stringify([view, filtered, items, hiddenCount]);
      if (key === rendered) return;
      rendered = key;
      exclusionNotice.hidden = hiddenCount === 0;
      hiddenCountLabel.textContent = `${hiddenCount} ${hiddenCount === 1 ? 'tab' : 'tabs'} hidden by exclusions`;
      showCandidates(
        view,
        items,
        filtered ? 'No recommendations match the filters' : 'No tab recommendations',
      );
    } catch {
      if (version !== scanVersion || confirmation.pending || working) return;
      rendered = null;
      exclusionNotice.hidden = true;
      showCandidates(view, [], 'Could not load recommendations');
    }
  }

  function requestConfirmation(saveFirst = false, tab: Recommendation | null = null) {
    if (!working) confirmation.open(selected, saveFirst, tab);
  }

  async function finishReview(action: Confirmation | null) {
    if (!action) return render();
    working = true;
    updateControls();
    status.textContent = action.saveFirst ? 'Saving bookmarks…' : 'Checking selected tabs…';
    try {
      const result = await reviewTabs(action);
      status.textContent = formatResult(result);
      if (!action.singleTab || result.closed) {
        for (const { id } of action.confirmed) {
          selected.delete(id);
          listView.uncheck(id);
        }
      }
    } catch {
      status.textContent = 'Could not revalidate the selected tabs. Closed 0.';
    } finally {
      working = false;
      updateControls();
      await snapshot.refresh();
    }
  }

  refresh.addEventListener(
    'click',
    handleAsync(() => snapshot.refresh()),
  );
  byId('manageRecommendationExclusions').addEventListener('click', () => {
    document.querySelector<HTMLButtonElement>('button[data-panel="settings"]')?.click();
    byId('excludedDomainsInput').focus();
  });
  close.addEventListener('click', () => requestConfirmation());
  save.addEventListener('click', () => requestConfirmation(true));
  return render;
}
