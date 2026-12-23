// =============================================================
// popup/ui/toggles.ts
// =============================================================

export function setToggleLabel(el: HTMLElement, on: boolean) {
  el.textContent = on ? 'on' : 'off';
  el.className = 'footer-sub ' + (on ? 'on' : 'off');
}
