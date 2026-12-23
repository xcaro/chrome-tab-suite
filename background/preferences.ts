import type { Preferences } from '@platform/contracts';
import { StorageService } from '@platform';

const defaults: Preferences = { autoDetect: false, keepNewest: true, enabledFeatures: {} };
const changes: Partial<Preferences> = {};

// Listen before the first read so a concurrent edit always wins, even on a retry.
let unsubscribe: ReturnType<typeof StorageService.onChanged> | undefined;

const onChanged: Parameters<typeof StorageService.onChanged>[0] = (updates, area) => {
  if (area !== 'local') return;
  for (const key of Object.keys(defaults)) {
    if (key in updates) {
      const fallback = defaults[key as keyof Preferences];
      Object.assign(changes, { [key]: updates[key]?.newValue ?? fallback });
    }
  }
};

let initialPreferences: Promise<Preferences> | undefined;

export async function getBackgroundPreferences() {
  unsubscribe ??= StorageService.onChanged(onChanged);
  initialPreferences ??= StorageService.get(defaults).catch((error) => {
    initialPreferences = undefined;
    throw error;
  });
  return { ...(await initialPreferences), ...changes };
}
