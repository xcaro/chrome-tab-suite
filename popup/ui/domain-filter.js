/** @import { FilterState } from '../../core/types.js' */

// =============================================================
// popup/ui/domain-filter.js
// =============================================================

import { isDomainToken } from '../../core/urls.js';

/**
 * @param {string} value
 * @param {string} removeLabel
 * @param {() => void} onRemove
 * @param {boolean} [isText]
 */
export function buildDomainTag(value, removeLabel, onRemove, isText = false) {
  const tag = document.createElement('div');
  tag.className = isText ? 'tag tag-text' : 'tag';
  const text = document.createElement('span');
  text.textContent = isText ? `🔍 ${value}` : value;
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'tag-remove';
  remove.textContent = '×';
  remove.setAttribute('aria-label', removeLabel);
  remove.addEventListener('click', onRemove);
  tag.append(text, remove);
  return tag;
}

/**
 * @param {object} options
 * @param {HTMLElement} options.tagsEl
 * @param {HTMLInputElement} options.inputEl
 * @param {HTMLButtonElement} options.addBtn
 * @param {FilterState} options.filterState
 * @param {() => void} [options.onChange]
 */
export function createDomainFilter({ tagsEl, inputEl, addBtn, filterState, onChange }) {
  /** @type {string | undefined} */
  let renderedFilters;

  function renderTags() {
    const key = JSON.stringify(filterState.filters);
    if (key === renderedFilters) return;
    renderedFilters = key;
    const tags = document.createDocumentFragment();
    filterState.filters.forEach(d => {
      const tag = buildDomainTag(d, `Remove ${d} filter`, () => {
        const index = filterState.filters.indexOf(d);
        if (index === -1) return;
        filterState.removeAt(index);
        renderTags();
        onChange?.();
      }, !isDomainToken(d));
      tags.appendChild(tag);
    });
    tagsEl.replaceChildren(tags);
  }

  /** @param {string} raw */
  function add(raw) {
    filterState.add(raw);
    renderTags();
    onChange?.();
  }

  addBtn.addEventListener('click', () => { add(inputEl.value); inputEl.value = ''; inputEl.focus(); });
  inputEl.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(inputEl.value); inputEl.value = ''; }
  });

  return { render: renderTags, add };
}
