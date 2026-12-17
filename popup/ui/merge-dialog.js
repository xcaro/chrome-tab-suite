import { buildMergeWindows } from '../../core/windows.js';
import { showActionResult } from './action-result.js';
import { showToast } from './toast.js';

const tabCount = count => count + (count === 1 ? ' tab' : ' tabs');

export function initMergeDialog(snapshot) {
  const byId = id => document.getElementById(id);
  const dialog = byId('mergeDialog');
  const open = byId('openMerge');
  const target = byId('mergeTarget');
  const list = byId('mergeSources');
  const selectAll = byId('mergeSelectAll');
  const submit = byId('mergeSubmit');
  let windows = [];
  let currentId;
  let destination;
  let sources = [];
  let busy = false;
  const selected = new Set();

  function updateSummary() {
    const count = sources.reduce((sum, win) => sum + (selected.has(win.id) ? win.tabIds.length : 0), 0);
    byId('mergeTotal').textContent = destination.label + ' will have ' + tabCount(destination.tabIds.length + count) + '.';
    byId('mergeNotice').textContent = selected.size === 0 ? 'Select a source window to move its tabs.'
      : (selected.size === 1 ? 'The source window' : 'The ' + selected.size + ' source windows') + ' will close when empty.';
    if (sources.some(win => selected.has(win.id) && win.hasGroups)) {
      byId('mergeNotice').append(' Moved tabs will leave their Chrome tab groups.');
    }
    selectAll.textContent = selected.size === sources.length ? 'Clear selection' : 'Select all';
    submit.textContent = count ? 'Move ' + tabCount(count) : 'Move tabs';
    submit.disabled = !count;
  }

  function showDestination(id, refresh = false) {
    destination = windows.find(win => win.id === id);
    if (!destination) {
      dialog.close();
      showToast('The destination is no longer available for merging.', 'info');
      return;
    }
    const previous = sources;
    sources = windows.filter(win => win.id !== id && win.incognito === destination.incognito);
    let needsReview = false;
    if (refresh) {
      // A live update must never add unreviewed tabs to a pending move.
      for (const source of previous) {
        if (!selected.has(source.id)) continue;
        const current = sources.find(win => win.id === source.id);
        const reviewed = new Set(source.tabIds);
        if (!current || current.tabIds.some(tabId => !reviewed.has(tabId))) {
          selected.delete(source.id);
          needsReview = true;
        }
      }
    } else {
      selected.clear();
      if (sources.length === 1) selected.add(sources[0].id);
    }
    target.replaceChildren(...windows.map(win => new Option([
      win.label, win.id === currentId ? 'Current' : '', win.incognito ? 'Incognito' : '', win.title,
    ].filter(Boolean).join(' · '), String(win.id))));
    target.value = String(id);
    target.style.setProperty('--w-hue', destination.hue);
    byId('mergeTargetDetails').textContent = [destination.title, tabCount(destination.tabIds.length)].filter(Boolean).join(' · ');

    const focusedId = refresh && document.activeElement?.value;
    let focusedCheck;
    list.replaceChildren(...sources.map(win => {
      const row = document.createElement('label');
      row.className = 'check-row merge-source';
      row.style.setProperty('--w-hue', win.hue);
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.value = String(win.id);
      check.checked = selected.has(win.id);
      if (check.value === focusedId) focusedCheck = check;
      const name = document.createElement('span');
      name.className = 'merge-name';
      name.textContent = win.label + (win.id === currentId ? ' · Current' : '');
      const title = document.createElement('small');
      title.textContent = win.title;
      title.title = win.title;
      name.append(title);
      const count = document.createElement('span');
      count.className = 'merge-count';
      count.textContent = tabCount(win.tabIds.length);
      row.append(check, name, count);
      return row;
    }));
    focusedCheck?.focus({ preventScroll: true });
    updateSummary();
    if (needsReview) byId('mergeNotice').prepend('Source windows changed. Review your selection. ');
  }

  open.addEventListener('click', async () => {
    if (busy) return;
    try {
      currentId = (await chrome.windows.getCurrent()).id;
      if (!windows.length || dialog.open) return;
      showDestination(windows.find(win => win.id === currentId)?.id ?? windows[0].id);
      dialog.showModal();
    } catch (error) {
      showToast(error.message, 'error');
    }
  });
  target.addEventListener('change', () => showDestination(Number(target.value)));
  list.addEventListener('change', ({ target: check }) => {
    const id = Number(check.value);
    if (check.checked) selected.add(id);
    else selected.delete(id);
    updateSummary();
  });
  selectAll.addEventListener('click', () => {
    const all = selected.size !== sources.length;
    selected.clear();
    for (const check of list.querySelectorAll('input')) {
      check.checked = all;
      if (all) selected.add(Number(check.value));
    }
    updateSummary();
  });
  byId('mergeDismiss').onclick = byId('mergeCancel').onclick = () => dialog.close();
  submit.addEventListener('click', async () => {
    if (busy || !selected.size) return;
    busy = open.disabled = true;
    dialog.close();
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'merge-windows',
        targetWindowId: destination.id,
        sources: sources.filter(win => selected.has(win.id)).map(({ id, tabIds }) => ({ id, tabIds })),
      });
      if (response.error) throw new Error(response.error);
      showActionResult(response.result);
    } catch (error) {
      showToast(error.message, 'error');
    } finally {
      busy = open.disabled = false;
      await snapshot.refresh();
    }
  });

  return windowNames => {
    const previous = windows;
    windows = buildMergeWindows(snapshot.current.tabs, snapshot.current.windows, windowNames);
    if (dialog.open && JSON.stringify(windows) !== JSON.stringify(previous)) {
      showDestination(destination.id, true);
    }
    open.hidden = windows.length === 0;
    return !open.hidden;
  };
}
