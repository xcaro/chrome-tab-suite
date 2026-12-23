// =============================================================
// popup/ui/domain-filter.ts
// =============================================================

import type { FilterState } from '@core/types';
import { isDomainToken } from '@core/urls';

export function buildDomainTag(
  value: string,
  removeLabel: string,
  onRemove: () => void,
  isText: boolean = false,
) {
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

export function createDomainFilter({
  tagsEl,
  inputEl,
  addBtn,
  filterState,
  onChange,
}: {
  tagsEl: HTMLElement;
  inputEl: HTMLInputElement;
  addBtn: HTMLButtonElement;
  filterState: FilterState;
  onChange?: () => void;
}) {
  let renderedFilters: string | undefined;

  function renderTags() {
    const key = JSON.stringify(filterState.filters);
    if (key === renderedFilters) return;
    renderedFilters = key;
    const tags = document.createDocumentFragment();
    filterState.filters.forEach((d) => {
      const tag = buildDomainTag(
        d,
        `Remove ${d} filter`,
        () => {
          const index = filterState.filters.indexOf(d);
          if (index === -1) return;
          filterState.removeAt(index);
          renderTags();
          onChange?.();
        },
        !isDomainToken(d),
      );
      tags.appendChild(tag);
    });
    tagsEl.replaceChildren(tags);
  }

  function add(raw: string) {
    filterState.add(raw);
    renderTags();
    onChange?.();
  }

  addBtn.addEventListener('click', () => {
    add(inputEl.value);
    inputEl.value = '';
    inputEl.focus();
  });
  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add(inputEl.value);
      inputEl.value = '';
    }
  });

  return { render: renderTags, add };
}
