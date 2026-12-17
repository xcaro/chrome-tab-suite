import { mergeWindowsInto } from '../../application/tab-actions.js';

export function registerWindowMerge() {
  let merging = false;
  chrome.runtime.onMessage.addListener((message, _sender, reply) => {
    if (message?.type !== 'merge-windows') return;
    if (merging) {
      reply({ error: 'Another window merge is in progress.' });
      return;
    }
    merging = true;
    mergeWindowsInto(message)
      .then(result => reply({ result }), error => reply({ error: error.message }))
      .finally(() => { merging = false; });
    return true;
  });
}
