// =============================================================
// popup/panels/vault.js
// =============================================================

import { TabsService } from '../../platform/chrome/tabs.js';
import { isDomainToken } from '../../core/urls.js';
import { createFilterState } from '../../core/filters.js';
import { createDomainFilter } from '../ui/domain-filter.js';
import { renderEmptyState } from '../ui/empty-state.js';
import { buildTabRow, reuseTabRow } from '../ui/tab-row.js';
import { renderKeyedList } from '../ui/keyed-list.js';
import { showToast } from '../ui/toast.js';
import { collectVaultTabs, formatVaultDate } from '../../application/save-vault.js';
import { saveVault } from '../commands.js';

function setProgress(pct) {
  const fill = document.getElementById('progressFill');
  if (!fill) return;
  const bar = fill.closest('.progress-bar');
  fill.style.width = pct + '%';
  bar?.classList.toggle('active', pct > 0);
}

function capitalizeDomain(domain) {
  return domain.replace(/^([a-z])/, c => c.toUpperCase());
}

export function init(snapshot) {
  const filterState = createFilterState();

  function updateFolderName() {
    const inp = document.getElementById('folderName');
    const domains = filterState.filters.filter(isDomainToken);
    inp.value = domains.length === 1 && filterState.filters.length === 1
      ? capitalizeDomain(domains[0])
      : formatVaultDate();
  }

  function renderMatchList() {
    const section = document.getElementById('vaultMatchSection');
    const list = document.getElementById('vaultMatchList');
    const badge = document.getElementById('vaultMatchBadge');
    const onBadge = document.getElementById('vaultFilterBadge');

    onBadge.style.display = filterState.hasFilters() ? '' : 'none';

    if (!filterState.hasFilters()) { section.style.display = 'none'; return; }

    const tabs = snapshot.current?.tabs;
    if (!tabs) return;
    const matched = collectVaultTabs(tabs, {
      filterState,
      skipPinned: document.getElementById('skipPinned').checked,
      skipDupes: document.getElementById('skipDupes').checked,
    });
    section.style.display = '';
    badge.textContent = matched.length;

    if (!matched.length) {
      renderEmptyState(list, {
        icon: '⚠',
        title: 'No tabs match',
        subtitle: 'No open tabs match the current filter',
        titleColor: 'var(--danger)',
      });
      return;
    }

    renderKeyedList(list, matched, tab => tab.id, (tab, state) =>
      reuseTabRow(state, tab, () => buildTabRow(tab, { onFocus: TabsService.focus })));
  }

  async function save() {
    const btn = document.getElementById('saveBtn');
    const folderName = document.getElementById('folderName').value.trim() || formatVaultDate();
    const skipDupes = document.getElementById('skipDupes').checked;
    const closeTabs = document.getElementById('closeTabs').checked;
    const skipPinned = document.getElementById('skipPinned').checked;

    btn.disabled = true;
    btn.innerHTML = '<span>⏳</span> Saving…';
    setProgress(10);

    try {
      const result = await saveVault({
        filterState,
        folderName,
        skipDupes,
        closeTabs,
        skipPinned,
        onProgress: setProgress,
      });

      if (!result.savedCount) {
        setProgress(0);
        showToast(result.saveFailed ? `Could not save ${result.saveFailed} tab(s)` : 'No valid tabs to save', 'error');
        return;
      }

      await snapshot.refresh();
      const notes = [`Saved ${result.savedCount} tabs to "${folderName}"${result.filterNote}`];
      if (result.saveFailed) notes.push(`${result.saveFailed} failed to save`);
      if (result.closure) {
        const { closed, skipped, failed } = result.closure;
        notes.push(`${closed} closed`, `${skipped} kept open`, `${failed} failed to close`);
      }
      showToast(notes.join(' · '), result.saveFailed || result.closure?.failed ? 'info' : 'success');
      setTimeout(() => setProgress(0), 1500);
    } catch (err) {
      showToast('Error: ' + err.message, 'error');
      setProgress(0);
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<span>💾</span> Save all tabs';
    }
  }

  document.getElementById('folderName').value = formatVaultDate();

  createDomainFilter({
    tagsEl: document.getElementById('vaultDomainTags'),
    inputEl: document.getElementById('vaultDomainInput'),
    addBtn: document.getElementById('vaultAddDomainBtn'),
    filterState,
    onChange: () => { updateFolderName(); renderMatchList(); },
  });

  document.getElementById('saveBtn').addEventListener('click', save);
  for (const id of ['skipDupes', 'skipPinned']) {
    document.getElementById(id).addEventListener('change', renderMatchList);
  }
  return renderMatchList;
}
