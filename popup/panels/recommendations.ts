import { handleAsync } from '@popup/ui/async';
import type { FilterState } from '@core/types';
import type { TabSnapshot } from '@popup/state/live-tab-refresh';
import type { NodeState } from '@popup/ui/keyed-list';
import type { Recommendation } from '@application/recommend-tabs';
import type { RecommendationsView } from '@platform/contracts';
import type { ReviewResult } from '@platform/command-types';
import { byId } from '@popup/ui/elements';
import { buildConfirmation, groupRecommendations, reconcileSelection } from '@popup/state/recommendations';
import { TabsService } from '@platform';
import { scanRecommendations } from '@application/recommend-tabs';
import { reviewTabs } from '@popup/commands';
import { createDomainFilter } from '@popup/ui/domain-filter';
import { buildExpandableGroup } from '@popup/ui/expandable-group';
import { memoizeNode, renderKeyedList } from '@popup/ui/keyed-list';
import { renderEmptyState } from '@popup/ui/empty-state';
import { buildRecommendationRow } from '@popup/ui/recommendation-row';
import { showToast } from '@popup/ui/toast';

async function jumpToTab(id: number) {
  try {
    await TabsService.focus(id);
  } catch {
    showToast('Could not jump to the tab', 'error');
  }
}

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
  const dialog = byId('recommendationsConfirm');
  const confirmTitle = byId('recommendationsConfirmTitle');
  const confirmNote = byId('recommendationsConfirmNote');
  const confirmAction = byId('recommendationsConfirmAction');

  let selected = new Map<number, Recommendation>();
  const checkboxes = new Map<number, HTMLInputElement>();
  const expandedGroups = new Set<string>();
  let pending: ReturnType<typeof buildConfirmation> | null = null;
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

    const badge = byId('recommendationsBadge');
    badge.textContent = String(next.length);
    badge.style.display = next.length ? '' : 'none';
    checkboxes.clear();
    if (!next.length) {
      renderEmptyState(list, { title: emptyTitle });
    } else {
      const expandedParents = new Set(
        [...list.querySelectorAll<HTMLDetailsElement>('.recommendation-children[open]')].map((details) =>
          Number(details.dataset.parentId),
        ),
      );
      const groups = groupRecommendations(next, view);
      renderKeyedList(
        list,
        [...groups],
        ([title]) => view + ':' + title,
        ([title, items], record) => {
          const state: NodeState & { marker?: HTMLElement } = record;
          if (!state.marker) {
            state.marker = document.createElement('span');
            state.marker.className = 'recommendation-marker';
            state.marker.setAttribute('aria-hidden', 'true');
          }
          const group = buildExpandableGroup(
            {
              title,
              items,
              countLabel: String(items.length),
              headerIcon: state.marker,
              initiallyExpanded: expandedGroups.has(record.key),
              onExpandedChange: (expanded) => {
                if (expanded) expandedGroups.add(record.key);
                else expandedGroups.delete(record.key);
              },
              renderContent(container, items) {
                renderKeyedList(
                  container,
                  items,
                  (item) => item.id,
                  (item, rowState: NodeState & { checkbox?: HTMLInputElement }) => {
                    const row = memoizeNode(rowState, [JSON.stringify(item)], () => {
                      const built = buildRecommendationRow(item, selected.has(item.id), {
                        onFocus: handleAsync(jumpToTab),
                        childrenExpanded: expandedParents.has(item.id),
                        onChange: (checked) => {
                          if (checked) selected.set(item.id, item);
                          else selected.delete(item.id);
                          updateControls();
                        },
                        onClose: () => requestConfirmation({ tab: item }),
                      });
                      rowState.checkbox = built.checkbox;
                      return built.row;
                    });
                    if (!rowState.checkbox) throw new Error('Missing recommendation checkbox');
                    rowState.checkbox.checked = selected.has(item.id);
                    checkboxes.set(item.id, rowState.checkbox);
                    return row;
                  },
                );
              },
            },
            state,
          );
          group.dataset.priority = String(items[0].priority);
          return group;
        },
      );
    }
    updateControls();
  }

  async function render() {
    domainFilter.render();
    if (pending || working || !snapshot.current) return;
    const version = ++scanVersion;
    const view = getView();
    try {
      const { items, hiddenCount } = await scanRecommendations(
        filterState,
        snapshot.current.tabs,
        snapshot.bookmarks,
      );
      if (version !== scanVersion || pending || working) return;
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
      if (version !== scanVersion || pending || working) return;
      rendered = null;
      exclusionNotice.hidden = true;
      showCandidates(view, [], 'Could not load recommendations');
    }
  }

  function requestConfirmation({
    saveFirst = false,
    tab = null,
  }: { saveFirst?: boolean; tab?: Recommendation | null } = {}) {
    if (pending || working || (!tab && !selected.size)) return;
    pending = buildConfirmation(selected.values(), saveFirst, tab);
    const { confirmed } = pending;

    if (tab) {
      confirmTitle.textContent = 'Close this tab?';
      confirmNote.textContent = tab.title || tab.url;
      confirmAction.textContent = 'Close tab';
    } else {
      const tabs = `${confirmed.length} selected ${confirmed.length === 1 ? 'tab' : 'tabs'}`;
      confirmTitle.textContent = saveFirst ? `Save and close ${tabs}?` : `Close ${tabs}?`;
      confirmNote.textContent = saveFirst
        ? 'Only tabs with a new bookmark that still qualify will close.'
        : 'Only tabs that still qualify will close.';
      confirmAction.textContent = saveFirst ? 'Save & Close' : 'Close tabs';
    }
    dialog.returnValue = '';
    dialog.showModal();
  }

  dialog.addEventListener(
    'close',
    handleAsync(async () => {
      const action = pending;
      pending = null;
      if (!action || dialog.returnValue !== 'confirm') {
        await render();
        return;
      }

      working = true;
      updateControls();
      status.textContent = action.saveFirst ? 'Saving bookmarks…' : 'Checking selected tabs…';
      try {
        const result = await reviewTabs(action);
        status.textContent = formatResult(result);
        if (!action.singleTab || result.closed) {
          for (const { id } of action.confirmed) {
            selected.delete(id);
            const checkbox = checkboxes.get(id);
            if (checkbox) checkbox.checked = false;
          }
        }
      } catch {
        status.textContent = 'Could not revalidate the selected tabs. Closed 0.';
      } finally {
        working = false;
        updateControls();
        await snapshot.refresh();
      }
    }),
  );

  refresh.addEventListener(
    'click',
    handleAsync(() => snapshot.refresh()),
  );
  byId('manageRecommendationExclusions').addEventListener('click', () => {
    document.querySelector<HTMLButtonElement>('button[data-panel="settings"]')?.click();
    byId('excludedDomainsInput').focus();
  });
  close.addEventListener('click', () => requestConfirmation());
  save.addEventListener('click', () => requestConfirmation({ saveFirst: true }));
  return render;
}
