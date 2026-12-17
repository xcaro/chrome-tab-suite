import { windowHueForId } from '../../core/windows.js';
import { renderKeyedList } from './keyed-list.js';

export function initWindowFilter(manager, onChange) {
  const row = document.getElementById('closerWindowFilterRow');
  const list = document.getElementById('closerWindowTags');
  const label = document.getElementById('windowFilterLabel');

  return ({ windowContext, hasDomainFilter, showWindowTags }, showActions) => {
    const { windowNames, windowTabCounts } = windowContext;
    list.style.display = showWindowTags ? '' : 'none';
    label.textContent = showWindowTags ? 'Filter by window' : 'Windows';
    row.style.display = !hasDomainFilter && (showWindowTags || showActions) ? '' : 'none';
    if (!showWindowTags) return;

    renderKeyedList(list, [...windowNames], ([id]) => id, ([winId, name], state) => {
      let tag = state.node;
      if (!tag) {
        tag = document.createElement('button');
        tag.type = 'button';
        tag.className = 'tag window-tag';
        tag.dataset.windowId = String(winId);
        tag.addEventListener('click', () => {
          manager.toggleWindow(winId);
          onChange();
        });
      }
      const selected = manager.selectedWindows.has(winId);
      const count = windowTabCounts.get(winId);
      const text = count ? `${name} (${count})` : name;
      if (tag.textContent !== text) tag.textContent = text;
      tag.classList.toggle('window-tag-active', selected);
      tag.setAttribute('aria-pressed', String(selected));
      tag.style.setProperty('--w-hue', windowHueForId(windowNames, winId));
      tag.title = `${selected ? 'Deselect' : 'Select'} ${name}`;
      return tag;
    });
  };
}
