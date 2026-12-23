// =============================================================
// popup/panels/vault.ts
// =============================================================

import { handleAsync } from '@popup/ui/async';
import type { TabSnapshot } from '@popup/state/live-tab-refresh';
import { byId } from '@popup/ui/elements';
import { TabsService } from '@platform';
import { isDomainToken } from '@core/urls';
import { createFilterState } from '@core/filters';
import { createDomainFilter } from '@popup/ui/domain-filter';
import { renderEmptyState } from '@popup/ui/empty-state';
import { buildTabRow, reuseTabRow } from '@popup/ui/tab-row';
import { renderKeyedList } from '@popup/ui/keyed-list';
import { errorMessage, showToast } from '@popup/ui/toast';
import { collectVaultTabs, formatVaultDate } from '@application/save-vault';
import { saveVault } from '@popup/commands';

function setProgress(pct: number) {
  const fill = byId('progressFill');
  if (!fill) return;
  const bar = fill.closest('.progress-bar');
  fill.style.width = pct + '%';
  bar?.classList.toggle('active', pct > 0);
}

function capitalizeDomain(domain: string) {
  return domain.replace(/^([a-z])/, (c) => c.toUpperCase());
}

export function init(snapshot: TabSnapshot) {
  const filterState = createFilterState();

  function updateFolderName() {
    const inp = byId('folderName');
    const domains = filterState.filters.filter(isDomainToken);
    inp.value =
      domains[0] && filterState.filters.length === 1 ? capitalizeDomain(domains[0]) : formatVaultDate();
  }

  function renderMatchList() {
    const section = byId('vaultMatchSection');
    const list = byId('vaultMatchList');
    const badge = byId('vaultMatchBadge');
    const onBadge = byId('vaultFilterBadge');

    onBadge.style.display = filterState.hasFilters() ? '' : 'none';

    if (!filterState.hasFilters()) {
      section.style.display = 'none';
      return;
    }

    const tabs = snapshot.current?.tabs;
    if (!tabs) return;
    const matched = collectVaultTabs(tabs, {
      filterState,
      skipPinned: byId('skipPinned').checked,
      skipDupes: byId('skipDupes').checked,
    });
    section.style.display = '';
    badge.textContent = String(matched.length);

    if (!matched.length) {
      renderEmptyState(list, {
        icon: '⚠',
        title: 'No tabs match',
        subtitle: 'No open tabs match the current filter',
        titleColor: 'var(--danger)',
      });
      return;
    }

    renderKeyedList(
      list,
      matched,
      (tab) => tab.id,
      (tab, state) =>
        reuseTabRow(state, tab, () => buildTabRow(tab, { onFocus: handleAsync(TabsService.focus) })),
    );
  }

  async function save() {
    const btn = byId('saveBtn');
    const folderName = byId('folderName').value.trim() || formatVaultDate();
    const skipDupes = byId('skipDupes').checked;
    const closeTabs = byId('closeTabs').checked;
    const skipPinned = byId('skipPinned').checked;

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
        showToast(
          result.saveFailed ? `Could not save ${result.saveFailed} tab(s)` : 'No valid tabs to save',
          'error',
        );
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
      showToast('Error: ' + errorMessage(err), 'error');
      setProgress(0);
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<span>💾</span> Save all tabs';
    }
  }

  byId('folderName').value = formatVaultDate();

  createDomainFilter({
    tagsEl: byId('vaultDomainTags'),
    inputEl: byId('vaultDomainInput'),
    addBtn: byId('vaultAddDomainBtn'),
    filterState,
    onChange: () => {
      updateFolderName();
      renderMatchList();
    },
  });

  byId('saveBtn').addEventListener('click', handleAsync(save));
  for (const id of ['skipDupes', 'skipPinned'] as const) {
    byId(id).addEventListener('change', renderMatchList);
  }
  return renderMatchList;
}
