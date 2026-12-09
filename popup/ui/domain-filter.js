// =============================================================
// popup/ui/domain-filter.js
// =============================================================

import { isDomainToken } from '../../core/urls.js';

export function createDomainFilter({ tagsEl, inputEl, addBtn, filterState, onChange }) {
  let renderedFilters;

  function renderTags() {
    const key = JSON.stringify(filterState.filters);
    if (key === renderedFilters) return;
    renderedFilters = key;
    const tags = document.createDocumentFragment();
    filterState.filters.forEach(d => {
      const isText  = !isDomainToken(d);
      const tag     = document.createElement('div');
      tag.className = isText ? 'tag tag-text' : 'tag';
      const text = document.createElement('span');
      text.textContent = isText ? `🔍 ${d}` : d;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'tag-remove';
      remove.textContent = '×';
      remove.setAttribute('aria-label', `Remove ${d} filter`);
      remove.addEventListener('click', () => {
        const index = filterState.filters.indexOf(d);
        if (index === -1) return;
        filterState.removeAt(index);
        renderTags();
        onChange?.();
      });
      tag.append(text, remove);
      tags.appendChild(tag);
    });
    tagsEl.replaceChildren(tags);
  }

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
