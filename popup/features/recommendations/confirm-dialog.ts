import type { Recommendation } from '@application/recommend-tabs';
import { byId } from '@popup/ui/elements';
import { handleAsync } from '@popup/ui/async';
import { buildConfirmation } from './state.ts';

export type Confirmation = ReturnType<typeof buildConfirmation>;

export function initConfirmation(onClose: (action: Confirmation | null) => Promise<void>) {
  const dialog = byId('recommendationsConfirm');
  const confirmTitle = byId('recommendationsConfirmTitle');
  const confirmNote = byId('recommendationsConfirmNote');
  const confirmAction = byId('recommendationsConfirmAction');

  let pending: Confirmation | null = null;
  dialog.addEventListener(
    'close',
    handleAsync(async () => {
      const action = pending;
      pending = null;
      await onClose(dialog.returnValue === 'confirm' ? action : null);
    }),
  );
  return {
    get pending() {
      return pending !== null;
    },
    open(
      selected: ReadonlyMap<number, Recommendation>,
      saveFirst = false,
      tab: Recommendation | null = null,
    ) {
      if (pending || (!tab && !selected.size)) return;
      pending = buildConfirmation(selected.values(), saveFirst, tab);
      const { confirmed } = pending;

      if (tab) {
        confirmTitle.textContent = 'Close this tab?';
        confirmNote.textContent = tab.title || tab.url;
        confirmAction.textContent = 'Close tab';
      } else {
        const tabs = `${confirmed.length} selected ${confirmed.length === 1 ? 'tab' : 'tabs'}`;
        confirmTitle.textContent = saveFirst ? `Save and close ${tabs}?` : `Close ${tabs}?`;
        confirmNote.textContent = saveFirst
          ? 'Only tabs with a new bookmark that still qualify will close.'
          : 'Only tabs that still qualify will close.';
        confirmAction.textContent = saveFirst ? 'Save & Close' : 'Close tabs';
      }
      dialog.returnValue = '';
      dialog.showModal();
    },
  };
}
