/**
 * Subscribe immediately, and detach the same callback when the view goes away.
 * @template T
 * @param {{ addListener(fn: T): void, removeListener(fn: T): void }} event
 * @param {T} listener
 */
export function listen(event, listener) {
  event.addListener(listener);
  return () => event.removeListener(listener);
}
