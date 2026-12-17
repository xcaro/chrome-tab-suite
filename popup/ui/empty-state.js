// =============================================================
// popup/ui/empty-state.js
// =============================================================

/** @param {{ icon?: string, title: string, subtitle?: string, titleColor?: string }} options */
export function buildEmptyState({ icon = '✓', title, subtitle = '', titleColor = '' }) {
  const root = document.createElement('div');
  root.className = 'empty-state';

  const iconEl = document.createElement('div');
  iconEl.className = 'e-icon';
  iconEl.textContent = icon;

  const titleEl = document.createElement('div');
  titleEl.className = 'e-title';
  titleEl.textContent = title;
  if (titleColor) titleEl.style.color = titleColor;

  const subtitleEl = document.createElement('div');
  subtitleEl.textContent = subtitle;

  root.append(iconEl, titleEl, subtitleEl);
  return root;
}

/**
 * @param {HTMLElement} container
 * @param {Parameters<typeof buildEmptyState>[0]} options
 */
export function renderEmptyState(container, options) {
  container.replaceChildren(buildEmptyState(options));
}
