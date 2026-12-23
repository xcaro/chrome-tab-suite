/** @import { FilterState } from '@core/types' */
/** @import { TabSnapshot } from '@popup/state/live-tab-refresh' */
/** @import { NodeState } from '@popup/ui/keyed-list' */
/** @import { Recommendation } from '@application/recommend-tabs' */
/** @import { RecommendationsView } from '@platform/contracts' */
/** @import { ReviewRequest, ReviewResult } from '@platform/command-types' */

import { byId } from '@popup/ui/elements';
import { matchesRecommendation } from '@core/recommendations';
import { parseDomainLevels } from '@core/urls';
import { TabsService } from '@platform';
import { scanRecommendations } from '@application/recommend-tabs';
import { reviewTabs } from '@popup/commands';
import { createDomainFilter } from '@popup/ui/domain-filter';
import { buildExpandableGroup } from '@popup/ui/expandable-group';
import { memoizeNode, renderKeyedList } from '@popup/ui/keyed-list';
import { renderEmptyState } from '@popup/ui/empty-state';
import { buildRecommendationRow } from '@popup/ui/recommendation-row';
import { showToast } from '@popup/ui/toast';

/** @param {number} id */
async function jumpToTab(id) {
  try {
    await TabsService.focus(id);
  } catch {
    showToast('Could not jump to the tab', 'error');
  }
}

/** @param {ReviewResult} result */
function formatResult({ closed, skipped, failed, saved, saveSkipped, saveFailed, revalidationFailed }) {
  const closeResult = `Closed ${closed} · Skipped ${skipped} after revalidation · Failed to close ${failed}`;
  if (saved === undefined) return closeResult;

  const saveResult = `Saved ${saved} · Duplicate saves skipped ${saveSkipped} · Failed to save ${saveFailed}`;
  return `${saveResult}. ${closeResult}.${revalidationFailed ? ' Could not refresh tabs after saving.' : ''}`;
}

/**
 * Keep the scan's priority order both within each group and across groups.
 * @param {Recommendation[]} items
 * @param {RecommendationsView} view
 */
function groupRecommendations(items, view) {
  /** @type {Map<string, Recommendation[]>} */
  const groups = new Map();
  for (const item of items) {
    const title = view === 'domain' ? parseDomainLevels(new URL(item.url).hostname).root : item.tier;
    const group = groups.get(title);
    if (group) group.push(item);
    else groups.set(title, [item]);
  }
  return groups;
}

/**
 * @param {FilterState} filterState
 * @param {TabSnapshot} snapshot
 * @param {() => RecommendationsView} [getView]
 */
export function init(filterState, snapshot, getView = () => 'priority') {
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

  /** @type {Map<number, Recommendation>} */
  const selected = new Map();
  /** @type {Map<number, HTMLInputElement>} */
  const checkboxes = new Map();
  /** @type {Set<string>} */
  const expandedGroups = new Set();
  /** @type {(ReviewRequest & { singleTab: boolean }) | null} */
  let pending = null;
  let working = false;
  let scanVersion = 0;
  /** @type {string | null} */
  let rendered = null;

  const domainFilter = createDomainFilter({
    tagsEl: byId('recommendationsDomainTags'),
    inputEl: byId('recommendationsDomainInput'),
    addBtn: byId('recommendationsAddDomainBtn'),
    filterState,
    onChange: render,
  });

  function updateControls() {
    count.textContent = `${selected.size} selected`;
    refresh.disabled = working;
    close.disabled = save.disabled = working || !selected.size;
    list.inert = working;
  }

  /**
   * @param {RecommendationsView} view
   * @param {Recommendation[]} next
   * @param {string} emptyTitle
   */
  function showCandidates(view, next, emptyTitle) {
    const visible = new Map(next.map(item => [item.id, item]));
    for (const [id, item] of selected) {
      const candidate = visible.get(id);
      if (!candidate || !matchesRecommendation(candidate, item)) selected.delete(id);
    }

    const badge = byId('recommendationsBadge');
    badge.textContent = String(next.length);
    badge.style.display = next.length ? '' : 'none';
    checkboxes.clear();
    if (!next.length) {
      renderEmptyState(list, { title: emptyTitle });
    } else {
      const expandedParents = new Set([...list.querySelectorAll('.recommendation-children[open]')]
        .map(details => Number(/** @type {HTMLDetailsElement} */ (details).dataset.parentId)));
      const groups = groupRecommendations(next, view);
      renderKeyedList(list, [...groups], ([title]) => view + ':' + title, ([title, items], record) => {
        /** @type {NodeState & { marker?: HTMLElement }} */
        const state = record;
        if (!state.marker) {
          state.marker = document.createElement('span');
          state.marker.className = 'recommendation-marker';
          state.marker.setAttribute('aria-hidden', 'true');
        }
        const group = buildExpandableGroup({
          title,
          tabs: items,
          countLabel: String(items.length),
          headerIcon: state.marker,
          initiallyExpanded: expandedGroups.has(record.key),
          onExpandedChange: expanded => {
            if (expanded) expandedGroups.add(record.key);
            else expandedGroups.delete(record.key);
          },
          renderItem: (item, rowState) => {
            const row = memoizeNode(rowState, [JSON.stringify(item)], () => {
              const built = buildRecommendationRow(item, selected.has(item.id), {
                onFocus: jumpToTab,
                childrenExpanded: expandedParents.has(item.id),
                onChange: checked => {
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
        }, state);
        group.dataset.priority = String(items[0].priority);
        return group;
      });
    }
    updateControls();
  }

  async function render() {
    domainFilter.render();
    if (pending || working || !snapshot.current) return;
    const version = ++scanVersion;
    const view = getView();
    try {
      const { items, hiddenCount } = await scanRecommendations(filterState, snapshot.current.tabs, snapshot.bookmarks);
      if (version !== scanVersion || pending || working) return;
      const filtered = filterState.hasFilters();
      const key = JSON.stringify([view, filtered, items, hiddenCount]);
      if (key === rendered) return;
      rendered = key;
      exclusionNotice.hidden = hiddenCount === 0;
      hiddenCountLabel.textContent = `${hiddenCount} ${hiddenCount === 1 ? 'tab' : 'tabs'} hidden by exclusions`;
      showCandidates(view, items, filtered ? 'No recommendations match the filters' : 'No tab recommendations');
    } catch {
      if (version !== scanVersion || pending || working) return;
      rendered = null;
      exclusionNotice.hidden = true;
      showCandidates(view, [], 'Could not load recommendations');
    }
  }

  /** @param {{ saveFirst?: boolean, tab?: Recommendation | null }} [options] */
  function requestConfirmation({ saveFirst = false, tab = null } = {}) {
    if (pending || working || (!tab && !selected.size)) return;
    const targets = tab ? [tab] : [...selected.values()];
    const confirmed = targets.map(({ id, url, reasonCode, cookieStoreId, incognito }) => cookieStoreId === undefined
      ? { id, url, reasonCode }
      : { id, url, reasonCode, cookieStoreId, incognito });
    pending = { confirmed, saveFirst, singleTab: Boolean(tab) };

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

  dialog.addEventListener('close', async () => {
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
  });

  refresh.addEventListener('click', () => snapshot.refresh());
  byId('manageRecommendationExclusions').addEventListener('click', () => {
    /** @type {HTMLButtonElement} */ (document.querySelector('button[data-panel="settings"]')).click();
    byId('excludedDomainsInput').focus();
  });
  close.addEventListener('click', () => requestConfirmation());
  save.addEventListener('click', () => requestConfirmation({ saveFirst: true }));
  return render;
}
