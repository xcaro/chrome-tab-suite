/** @import { OpeningOrder } from '@core/types' */
/** @typedef {{ last: number, tabs: OpeningOrder }} SessionOrder */
/** @typedef {(order: SessionOrder) => boolean} Change */

import { storage, TabsService } from '@platform/driver';

// Keep the existing session key so Sort and Dedup share the same history.
const OPENED_ORDER_KEY = 'tabSortOpenedOrder';
const WRITE_DELAY_MS = 20;
let tracking = /* @__PURE__ */ Promise.resolve();
/** @type {Change[]} */
let pending = [];
/** @type {number | undefined} */
let timer;

/** @returns {Promise<SessionOrder>} */
async function readOrder() {
  const values = await storage.session.get(OPENED_ORDER_KEY);
  return /** @type {SessionOrder | undefined} */ (values[OPENED_ORDER_KEY]) ?? { last: 0, tabs: {} };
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
    if (changed) await storage.session.set({ [OPENED_ORDER_KEY]: order });
  }).catch(error => console.warn('Could not record tab opening order', error));
}

/** @param {Change} change */
function track(change) {
  pending.push(change);
  if (pending.length === 1) timer = setTimeout(flush, WRITE_DELAY_MS);
}

/**
 * Flush queued tab events before returning the session ranks.
 * @returns {Promise<OpeningOrder>}
 */
export async function getTabOpeningOrder() {
  // Sort and Auto Dedup in the worker must see all events through this call.
  flush();
  await tracking;
  return (await readOrder()).tabs;
}

export function registerTabOpeningOrder() {
  return TabsService.watch({
    created({ id }) {
      if (id === undefined) return;
      track(order => {
        order.tabs[id] = ++order.last;
        return true;
      });
    },
    removed: id => track(order => {
      if (!(id in order.tabs)) return false;
      delete order.tabs[id];
      return true;
    }),
    replaced: (addedId, removedId) => track(order => {
      const previous = order.tabs[removedId];
      delete order.tabs[removedId];
      if (previous === undefined) delete order.tabs[addedId];
      else order.tabs[addedId] = previous;
      return true;
    }),
  });
}
