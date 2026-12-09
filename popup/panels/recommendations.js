import { matchesRecommendation } from '../../core/recommendations.js';
import { TabsService } from '../../core/tabs.js';
import { closeRecommendedTabs, saveAndCloseRecommendedTabs, scanRecommendations } from '../usecases/recommend-tabs.js';
import { createDomainFilter } from '../ui/domain-filter.js';
import { buildExpandableGroup } from '../ui/expandable-group.js';
import { renderEmptyState } from '../ui/empty-state.js';
import { markActiveTab } from '../ui/tab-row.js';
import { showToast } from '../ui/toast.js';

async function jumpToTab(id) {
  try {
    await TabsService.focus(id);
  } catch {
    showToast('Could not jump to the tab', 'error');
  }
}

const accessTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function buildChildren(item, expanded) {
  const details = document.createElement('details');
  details.className = 'recommendation-children';
  details.dataset.parentId = item.id;
  details.open = expanded;
  const summary = document.createElement('summary');
  const count = item.children.length;
  summary.textContent = `${count} open ${count === 1 ? 'tab' : 'tabs'} from this search`;
  const list = document.createElement('ul');
  for (const child of item.children) {
    const entry = document.createElement('li');
    const jump = document.createElement('button');
    jump.type = 'button';
    jump.className = 'tab-meta-title';
    jump.title = `Jump to ${child.title}`;
    jump.textContent = child.title;
    jump.addEventListener('click', () => jumpToTab(child.id));
    const meta = document.createElement('span');
    let lastActive = 'Last access unknown';
    if (child.lastAccessed) {
      const days = Math.floor((Date.now() - child.lastAccessed) / 86_400_000);
      lastActive = days < 1 ? 'Active in the last day' : `Last active ${days} ${days === 1 ? 'day' : 'days'} ago`;
      meta.title = accessTime.format(child.lastAccessed);
    }
    meta.textContent = `${child.host} · ${lastActive}`;
    markActiveTab(child, entry, meta);
    entry.append(jump, meta);
    list.appendChild(entry);
  }
  details.append(summary, list);
  return details;
}

function buildRow(item, checked, { onChange, onClose, childrenExpanded }) {
  const row = document.createElement('div');
  row.className = 'tabset-tab-row';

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
  title.title = title.textContent;
  checkbox.setAttribute('aria-labelledby', title.id);

  meta.appendChild(title);
  if (item.title && item.title !== item.url) {
    const url = document.createElement('span');
    url.className = 'tab-meta-url';
    url.title = url.textContent = item.url;
    meta.appendChild(url);
  }

  const location = [item.windowLabel, item.tabPosition && `Tab ${item.tabPosition}`].filter(Boolean).join(' · ');
  const details = document.createElement('span');
  details.className = 'recommendation-details';
  details.id = `recommendation-reason-${item.id}`;
  const reason = document.createElement('span');
  reason.className = 'recommendation-reason';
  reason.dataset.priority = item.priority;
  reason.textContent = `${item.tier} · ${item.reason}`;
  details.appendChild(reason);
  if (location) details.append(` · ${location}`);
  checkbox.setAttribute('aria-describedby', details.id);
  if (item.bookmarked) {
    const ribbon = document.createElement('span');
    ribbon.className = 'recommendation-bookmark';
    ribbon.id = `recommendation-bookmark-${item.id}`;
    ribbon.title = 'This URL is bookmarked';
    ribbon.setAttribute('role', 'img');
    ribbon.setAttribute('aria-label', ribbon.title);
    checkbox.setAttribute('aria-describedby', `${details.id} ${ribbon.id}`);
    row.classList.add('has-bookmark');
    row.appendChild(ribbon);
  }
  meta.appendChild(details);

  const tabLabel = location ? `${title.textContent} · ${location}` : title.textContent;

  const jump = document.createElement('button');
  jump.type = 'button';
  jump.className = 'focus-btn';
  jump.textContent = '↗';
  jump.title = 'Jump to tab';
  jump.setAttribute('aria-label', `Jump to ${tabLabel}`);
  jump.addEventListener('click', () => jumpToTab(item.id));

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'close-tab-btn';
  close.textContent = '✕';
  close.title = 'Close this tab';
  close.setAttribute('aria-label', `Close ${tabLabel}`);
  close.addEventListener('click', onClose);

  selection.appendChild(meta);
  row.append(selection, jump, close);
  if (item.children.length) {
    row.classList.add('has-children');
    row.appendChild(buildChildren(item, childrenExpanded));
  }
  return { row, checkbox };
}

function formatResult({ closed, skipped, failed, saved, saveSkipped, saveFailed, revalidationFailed }) {
  const closeResult = `Closed ${closed} · Skipped ${skipped} after revalidation · Failed to close ${failed}`;
  if (saved === undefined) return closeResult;

  const saveResult = `Saved ${saved} · Duplicate saves skipped ${saveSkipped} · Failed to save ${saveFailed}`;
  return `${saveResult}. ${closeResult}.${revalidationFailed ? ' Could not refresh tabs after saving.' : ''}`;
}

export function init(filterState, snapshot) {
  const list = document.getElementById('recommendationsList');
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
      const groups = document.createDocumentFragment();
      const tiers = new Map();
      for (const item of next) {
        if (!tiers.has(item.tier)) tiers.set(item.tier, []);
        tiers.get(item.tier).push(item);
      }
      for (const [tier, items] of tiers) {
        const marker = document.createElement('span');
        marker.className = 'recommendation-marker';
        marker.setAttribute('aria-hidden', 'true');
        const group = buildExpandableGroup({
          title: tier,
          tabs: items,
          countLabel: String(items.length),
          headerIcon: marker,
          initiallyExpanded: expandedTiers.has(tier),
          onExpandedChange: expanded => {
            if (expanded) expandedTiers.add(tier);
            else expandedTiers.delete(tier);
          },
          renderTabRow: item => {
            const { row, checkbox } = buildRow(item, selected.has(item.id), {
              childrenExpanded: expandedParents.has(item.id),
              onChange: checked => {
                if (checked) selected.set(item.id, item);
                else selected.delete(item.id);
                updateControls();
              },
              onClose: () => requestConfirmation({ tab: item }),
            });
            checkboxes.set(item.id, checkbox);
            return row;
          },
        });
        group.dataset.priority = items[0].priority;
        groups.appendChild(group);
      }
      list.replaceChildren(groups);
    }
    updateControls();
  }

  async function render() {
    domainFilter.render();
    if (pending || working || !snapshot.current) return;
    const version = ++scanVersion;
    try {
      const next = await scanRecommendations(filterState, snapshot.current.tabs);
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
      await snapshot.refresh();
    }
  });

  refresh.addEventListener('click', () => snapshot.refresh());
  close.addEventListener('click', () => requestConfirmation());
  save.addEventListener('click', () => requestConfirmation({ saveFirst: true }));
  return render;
}
