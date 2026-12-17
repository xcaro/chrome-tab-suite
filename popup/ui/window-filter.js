/** @import { ManagerState, ManagerModel } from '../state/manager.js' */

import { byId } from './elements.js';
import { windowHueForId } from '../../core/windows.js';
import { renderKeyedList } from './keyed-list.js';

/**
 * @param {ManagerState} manager
 * @param {() => void} onChange
 * @returns {(model: ManagerModel, showActions: boolean) => void}
 */
export function initWindowFilter(manager, onChange) {
  const row = byId('closerWindowFilterRow');
  const list = byId('closerWindowTags');
  const label = byId('windowFilterLabel');

  return ({ windowContext, hasDomainFilter, showWindowTags }, showActions) => {
    const { windowNames, windowTabCounts } = windowContext;
    list.style.display = showWindowTags ? '' : 'none';
    label.textContent = showWindowTags ? 'Filter by window' : 'Windows';
    row.style.display = !hasDomainFilter && (showWindowTags || showActions) ? '' : 'none';
    if (!showWindowTags) return;

    renderKeyedList(list, [...windowNames], ([id]) => id, ([winId, name], state) => {
      let tag = /** @type {HTMLButtonElement | undefined} */ (state.node);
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
      tag.style.setProperty('--w-hue', String(windowHueForId(windowNames, winId)));
      tag.title = `${selected ? 'Deselect' : 'Select'} ${name}`;
      return tag;
    });
  };
}
