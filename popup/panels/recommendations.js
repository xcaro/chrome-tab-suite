import { matchesRecommendation } from '../../core/recommendations.js';
import { TabsService } from '../../platform/chrome/tabs.js';
import { closeRecommendedTabs, saveAndCloseRecommendedTabs, scanRecommendations } from '../../application/recommend-tabs.js';
import { createDomainFilter } from '../ui/domain-filter.js';
import { buildExpandableGroup } from '../ui/expandable-group.js';
import { memoizeNode, renderKeyedList } from '../ui/keyed-list.js';
import { renderEmptyState } from '../ui/empty-state.js';
import { buildRecommendationRow } from '../ui/recommendation-row.js';
import { showToast } from '../ui/toast.js';

async function jumpToTab(id) {
  try {
    await TabsService.focus(id);
  } catch {
    showToast('Could not jump to the tab', 'error');
  }
}

function formatResult({ closed, skipped, failed, saved, saveSkipped, saveFailed, revalidationFailed }) {
  const closeResult = `Closed ${closed} · Skipped ${skipped} after revalidation · Failed to close ${failed}`;
  if (saved === undefined) return closeResult;

  const saveResult = `Saved ${saved} · Duplicate saves skipped ${saveSkipped} · Failed to save ${saveFailed}`;
  return `${saveResult}. ${closeResult}.${revalidationFailed ? ' Could not refresh tabs after saving.' : ''}`;
}

export function init(filterState, snapshot) {
  const list = document.getElementById('recommendationsList');
  const exclusionNotice = document.getElementById('recommendationsExclusionNotice');
  const hiddenCountLabel = document.getElementById('recommendationsHiddenCount');
  const refresh = document.getElementById('recommendationsRefresh');
  const close = document.getElementById('recommendationsClose');
  const save = document.getElementById('recommendationsSave');
  const count = document.getElementById('recommendationsSelection');
  const status = document.getElementById('recommendationsResult');
  const dialog = document.getElementById('recommendationsConfirm');
  const confirmTitle = document.getElementById('recommendationsConfirmTitle');
  const confirmNote = document.getElementById('recommendationsConfirmNote');
  const confirmAction = document.getElementById('recommendationsConfirmAction');

  const selected = new Map();
  const checkboxes = new Map();
  const expandedTiers = new Set();
  let pending = null;
  let working = false;
  let scanVersion = 0;
  let rendered = null;

  const domainFilter = createDomainFilter({
    tagsEl: document.getElementById('recommendationsDomainTags'),
    inputEl: document.getElementById('recommendationsDomainInput'),
    addBtn: document.getElementById('recommendationsAddDomainBtn'),
    filterState,
    onChange: render,
  });

  function updateControls() {
    count.textContent = `${selected.size} selected`;
    refresh.disabled = working;
    close.disabled = save.disabled = working || !selected.size;
    list.inert = working;
  }

  function showCandidates(next, emptyTitle) {
    const visible = new Map(next.map(item => [item.id, item]));
    for (const [id, item] of selected) {
      if (!visible.has(id) || !matchesRecommendation(visible.get(id), item)) selected.delete(id);
    }

    const badge = document.getElementById('recommendationsBadge');
    badge.textContent = next.length;
    badge.style.display = next.length ? '' : 'none';
    checkboxes.clear();
    if (!next.length) {
      renderEmptyState(list, { title: emptyTitle });
    } else {
      const expandedParents = new Set([...list.querySelectorAll('.recommendation-children[open]')]
        .map(details => Number(details.dataset.parentId)));
      const tiers = new Map();
      for (const item of next) {
        if (!tiers.has(item.tier)) tiers.set(item.tier, []);
        tiers.get(item.tier).push(item);
      }
      renderKeyedList(list, [...tiers], ([tier]) => tier, ([tier, items], state) => {
        if (!state.marker) {
          state.marker = document.createElement('span');
          state.marker.className = 'recommendation-marker';
          state.marker.setAttribute('aria-hidden', 'true');
        }
        const group = buildExpandableGroup({
          title: tier,
          tabs: items,
          countLabel: String(items.length),
          headerIcon: state.marker,
          initiallyExpanded: expandedTiers.has(tier),
          onExpandedChange: expanded => {
            if (expanded) expandedTiers.add(tier);
            else expandedTiers.delete(tier);
          },
          renderTabRow: (item, _options, rowState) => {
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
            rowState.checkbox.checked = selected.has(item.id);
            checkboxes.set(item.id, rowState.checkbox);
            return row;
          },
        }, state);
        group.dataset.priority = items[0].priority;
        return group;
      });
    }
    updateControls();
  }

  async function render() {
    domainFilter.render();
    if (pending || working || !snapshot.current) return;
    const version = ++scanVersion;
    try {
      const { items, hiddenCount } = await scanRecommendations(filterState, snapshot.current.tabs, snapshot.bookmarks);
      if (version !== scanVersion || pending || working) return;
      const filtered = filterState.hasFilters();
      const key = JSON.stringify([filtered, items, hiddenCount]);
      if (key === rendered) return;
      rendered = key;
      exclusionNotice.hidden = hiddenCount === 0;
      hiddenCountLabel.textContent = `${hiddenCount} ${hiddenCount === 1 ? 'tab' : 'tabs'} hidden by exclusions`;
      showCandidates(items, filtered ? 'No recommendations match the filters' : 'No tab recommendations');
    } catch {
      if (version !== scanVersion || pending || working) return;
      rendered = null;
      exclusionNotice.hidden = true;
      showCandidates([], 'Could not load recommendations');
    }
  }

  function requestConfirmation({ saveFirst = false, tab = null } = {}) {
    if (pending || working || (!tab && !selected.size)) return;
    const targets = tab ? [tab] : [...selected.values()];
    const confirmed = targets.map(({ id, url, reasonCode }) => ({ id, url, reasonCode }));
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
      const run = action.saveFirst ? saveAndCloseRecommendedTabs : closeRecommendedTabs;
      const result = await run(action.confirmed);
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
  document.getElementById('manageRecommendationExclusions').addEventListener('click', () => {
    document.querySelector('button[data-panel="settings"]').click();
    document.getElementById('excludedDomainsInput').focus();
  });
  close.addEventListener('click', () => requestConfirmation());
  save.addEventListener('click', () => requestConfirmation({ saveFirst: true }));
  return render;
}
