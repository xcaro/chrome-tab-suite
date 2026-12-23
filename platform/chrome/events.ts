// Subscribe immediately, and detach the same callback when the view goes away.

export function listen<T>(event: { addListener(fn: T): void; removeListener(fn: T): void }, listener: T) {
  event.addListener(listener);
  return () => event.removeListener(listener);
}
