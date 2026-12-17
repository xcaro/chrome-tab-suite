/** @import { OpeningOrder } from '../../core/types.js' */
/** @typedef {{ last: number, tabs: OpeningOrder }} SessionOrder */
/** @typedef {(order: SessionOrder) => boolean} Change */

// Keep the existing session key so Sort and Dedup share the same history.
const OPENED_ORDER_KEY = 'tabSortOpenedOrder';
const WRITE_DELAY_MS = 20;
let tracking = Promise.resolve();
/** @type {Change[]} */
let pending = [];
/** @type {number | undefined} */
let timer;

/** @returns {Promise<SessionOrder>} */
async function readOrder() {
  /** @type {{ tabSortOpenedOrder?: SessionOrder }} */
  const values = await chrome.storage.session.get(OPENED_ORDER_KEY);
  return values[OPENED_ORDER_KEY] ?? { last: 0, tabs: {} };
}

function flush() {
  if (!pending.length) return;
  clearTimeout(timer);
  const changes = pending;
  pending = [];
  tracking = tracking.then(async () => {
    const order = await readOrder();
    let changed = false;
    for (const change of changes) {
      if (change(order)) changed = true;
    }
    if (changed) await chrome.storage.session.set({ [OPENED_ORDER_KEY]: order });
  }).catch(error => console.warn('Could not record tab opening order', error));
}

/** @param {Change} change */
function track(change) {
  pending.push(change);
  if (pending.length === 1) timer = setTimeout(flush, WRITE_DELAY_MS);
}

/**
 * Flush queued Chrome events before returning the session ranks.
 * @returns {Promise<OpeningOrder>}
 */
export async function getTabOpeningOrder() {
  // Sort and Auto Dedup in the worker must see all events through this call.
  flush();
  await tracking;
  return (await readOrder()).tabs;
}

export function registerTabOpeningOrder() {
  chrome.tabs.onCreated.addListener(({ id }) => {
    if (id === undefined) return;
    track(order => {
      order.tabs[id] = ++order.last;
      return true;
    });
  });
  chrome.tabs.onRemoved.addListener(id => track(order => {
    if (!(id in order.tabs)) return false;
    delete order.tabs[id];
    return true;
  }));
  chrome.tabs.onReplaced.addListener((addedId, removedId) => track(order => {
    const previous = order.tabs[removedId];
    delete order.tabs[removedId];
    if (previous === undefined) delete order.tabs[addedId];
    else order.tabs[addedId] = previous;
    return true;
  }));
}
