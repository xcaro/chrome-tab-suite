import type { OpeningOrder } from '@core/types';
import { storage, TabsService } from '@platform/driver';

type SessionOrder = { last: number; tabs: OpeningOrder };
type Change = (order: SessionOrder) => boolean;

// Keep the existing session key so Sort and Dedup share the same history.
const OPENED_ORDER_KEY = 'tabSortOpenedOrder';
const WRITE_DELAY_MS = 20;
let tracking = /* @__PURE__ */ Promise.resolve();
let pending: Change[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

async function readOrder(): Promise<SessionOrder> {
  const values = await storage.session.get(OPENED_ORDER_KEY);
  return (values[OPENED_ORDER_KEY] as SessionOrder | undefined) ?? { last: 0, tabs: {} };
}

function flush() {
  if (!pending.length) return;
  clearTimeout(timer);
  const changes = pending;
  pending = [];
  tracking = tracking
    .then(async () => {
      const order = await readOrder();
      let changed = false;
      for (const change of changes) {
        if (change(order)) changed = true;
      }
      if (changed) await storage.session.set({ [OPENED_ORDER_KEY]: order });
    })
    .catch((error) => console.warn('Could not record tab opening order', error));
}

function track(change: Change) {
  pending.push(change);
  if (pending.length === 1) timer = setTimeout(flush, WRITE_DELAY_MS);
}

// Flush queued tab events before returning the session ranks.
export async function getTabOpeningOrder(): Promise<OpeningOrder> {
  // Sort and Auto Dedup in the worker must see all events through this call.
  flush();
  await tracking;
  return (await readOrder()).tabs;
}

export function registerTabOpeningOrder() {
  return TabsService.watch({
    created({ id }) {
      if (id === undefined) return;
      track((order) => {
        order.tabs[id] = ++order.last;
        return true;
      });
    },
    removed: (id) =>
      track((order) => {
        if (!(id in order.tabs)) return false;
        delete order.tabs[id];
        return true;
      }),
    replaced: (addedId, removedId) =>
      track((order) => {
        const previous = order.tabs[removedId];
        delete order.tabs[removedId];
        if (previous === undefined) delete order.tabs[addedId];
        else order.tabs[addedId] = previous;
        return true;
      }),
  });
}
