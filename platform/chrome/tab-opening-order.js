// Keep the existing session key so Sort and Dedup share the same history.
const OPENED_ORDER_KEY = 'tabSortOpenedOrder';
let tracking = Promise.resolve();

async function readOrder() {
  const values = await chrome.storage.session.get(OPENED_ORDER_KEY);
  return values[OPENED_ORDER_KEY] ?? { last: 0, tabs: {} };
}

export async function getTabOpeningOrder() {
  // In the worker, the triggering onCreated event may still be writing its entry.
  await tracking;
  return (await readOrder()).tabs;
}

export function registerTabOpeningOrder() {
  function track(change) {
    tracking = tracking.then(async () => {
      const order = await readOrder();
      if (change(order)) await chrome.storage.session.set({ [OPENED_ORDER_KEY]: order });
    }).catch(error => console.warn('Could not record tab opening order', error));
  }

  chrome.tabs.onCreated.addListener(tab => {
    if (tab.id === undefined) return;
    track(order => {
      order.tabs[tab.id] = ++order.last;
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
