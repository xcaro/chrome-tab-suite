import { matchesRecommendation } from '../../core/recommendations.js';
import { TabsService } from '../../core/tabs.js';
import { closeRecommendedTabs, saveAndCloseRecommendedTabs, scanRecommendations } from '../usecases/recommend-tabs.js';
import { createDomainFilter } from '../ui/domain-filter.js';
import { renderEmptyState } from '../ui/empty-state.js';
import { PanelHooks } from '../ui/nav.js';
import { GlobalStats } from '../ui/stats.js';
import { showToast } from '../ui/toast.js';

function buildRow(item, checked, { onChange, onClose }) {
  const row = document.createElement('div');
  row.className = 'recommendation-row';

  const selection = document.createElement('label');
  selection.className = 'check-row recommendation-selection';
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = checked;
  checkbox.addEventListener('change', () => onChange(checkbox.checked));
  selection.appendChild(checkbox);

  const meta = document.createElement('span');
  meta.className = 'tab-meta';
  const title = document.createElement('span');
  title.className = 'tab-meta-title';
  title.id = `recommendation-title-${item.id}`;
  title.textContent = item.title || item.url;
  checkbox.setAttribute('aria-labelledby', title.id);

  meta.appendChild(title);
  if (item.title && item.title !== item.url) {
    const url = document.createElement('span');
    url.className = 'tab-meta-url';
    url.textContent = item.url;
    meta.appendChild(url);
  }

  const location = [item.windowLabel, item.tabPosition && `Tab ${item.tabPosition}`].filter(Boolean).join(' · ');
  const reason = document.createElement('span');
  reason.className = 'recommendation-reason';
  reason.id = `recommendation-reason-${item.id}`;
  const reasonText = item.reasonCode === 'duplicate' ? item.reason : `${item.tier} · ${item.reason}`;
  reason.textContent = location ? `${reasonText} · ${location}` : reasonText;
  checkbox.setAttribute('aria-describedby', reason.id);
  meta.appendChild(reason);

  const actions = document.createElement('div');
  actions.className = 'recommendation-row-actions';
  const tabLabel = location ? `${title.textContent} · ${location}` : title.textContent;

  const jump = document.createElement('button');
  jump.type = 'button';
  jump.className = 'focus-btn visible';
  jump.textContent = '↗';
  jump.title = 'Jump to tab';
  jump.setAttribute('aria-label', `Jump to ${tabLabel}`);
  jump.addEventListener('click', async () => {
    try {
      await TabsService.focus(item.id);
    } catch {
      showToast('Could not jump to the tab', 'error');
    }
  });

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'close-tab-btn';
  close.textContent = '×';
  close.title = 'Close this tab';
  close.setAttribute('aria-label', `Close ${tabLabel}`);
  close.addEventListener('click', onClose);

  actions.append(jump, close);
  selection.appendChild(meta);
  row.append(selection, actions);
  return { row, checkbox };
}

function formatResult({ closed, skipped, failed, saved, saveSkipped, saveFailed, revalidationFailed }) {
  const closeResult = `Closed ${closed} · Skipped ${skipped} after revalidation · Failed to close ${failed}`;
  if (saved === undefined) return closeResult;

  const saveResult = `Saved ${saved} · Duplicate saves skipped ${saveSkipped} · Failed to save ${saveFailed}`;
  return `${saveResult}. ${closeResult}.${revalidationFailed ? ' Could not refresh tabs after saving.' : ''}`;
}

export function init(filterState) {
  const panel = document.getElementById('panel-recommendations');
  const list = document.getElementById('recommendationsList');
  const refresh = document.getElementById('recommendationsRefresh');
  const selectDuplicates = document.getElementById('recommendationsSelectDuplicates');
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
  let candidates = [];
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
    selectDuplicates.disabled = working || !candidates.some(item =>
      item.reasonCode === 'duplicate' && !selected.has(item.id)
    );
    list.inert = working;
  }

  function showCandidates(next, emptyTitle) {
    candidates = next;
    const visible = new Map(next.map(item => [item.id, item]));
    for (const [id, item] of selected) {
      if (!visible.has(id) || !matchesRecommendation(visible.get(id), item)) selected.delete(id);
    }

    checkboxes.clear();
    if (!next.length) {
      renderEmptyState(list, { title: emptyTitle });
    } else {
      const rows = document.createDocumentFragment();
      for (const item of next) {
        const { row, checkbox } = buildRow(item, selected.has(item.id), {
          onChange: checked => {
            if (checked) selected.set(item.id, item);
            else selected.delete(item.id);
            updateControls();
          },
          onClose: () => requestConfirmation({ tab: item }),
        });
        checkboxes.set(item.id, checkbox);
        rows.appendChild(row);
      }
      list.replaceChildren(rows);
    }
    updateControls();
  }

  async function render() {
    domainFilter.render();
    if (pending || working) return;
    const version = ++scanVersion;
    try {
      const next = await scanRecommendations(filterState);
      if (version !== scanVersion || pending || working) return;
      const filtered = filterState.hasFilters();
      const key = JSON.stringify([filtered, next]);
      if (key === rendered) return;
      rendered = key;
      showCandidates(next, filtered ? 'No recommendations match the filters' : 'No tab recommendations');
    } catch {
      if (version !== scanVersion || pending || working) return;
      rendered = null;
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
      await Promise.allSettled([render(), GlobalStats.refresh()]);
    }
  });

  refresh.addEventListener('click', render);
  selectDuplicates.addEventListener('click', () => {
    for (const item of candidates) {
      if (item.reasonCode !== 'duplicate') continue;
      selected.set(item.id, item);
      checkboxes.get(item.id).checked = true;
    }
    updateControls();
  });
  close.addEventListener('click', () => requestConfirmation());
  save.addEventListener('click', () => requestConfirmation({ saveFirst: true }));
  chrome.tabs.onActivated.addListener(() => {
    if (panel.classList.contains('active')) render();
  });
  PanelHooks.recommendations = render;
}
