import type { Unsubscribe } from '@platform/contracts';

export function listen<T>(
  event: { addListener(fn: T): void; removeListener(fn: T): void },
  listener: T,
): Unsubscribe {
  event.addListener(listener);
  return () => event.removeListener(listener);
}
