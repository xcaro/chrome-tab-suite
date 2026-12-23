import type { PopupElements } from './element-types.d.ts';

// Look up a required control in app.html. Dynamic elements use normal DOM queries.
export function byId<K extends keyof PopupElements>(id: K): PopupElements[K] {
  const element = document.getElementById(id);
  if (!element) throw new Error('Missing required popup element #' + id);
  return element as PopupElements[K];
}
