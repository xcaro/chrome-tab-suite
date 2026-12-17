// =============================================================
// popup/ui/toggles.js
// =============================================================

/**
 * @param {HTMLElement} el
 * @param {boolean} on
 */
export function setToggleLabel(el, on) {
  el.textContent = on ? 'on' : 'off';
  el.className   = 'footer-sub ' + (on ? 'on' : 'off');
}
