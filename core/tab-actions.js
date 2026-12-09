export function hasPendingNavigation(tab) {
  return Boolean(tab.pendingUrl && tab.pendingUrl !== tab.url);
}

export function planTabClosures(targets, liveTabs, protect = () => false) {
  const uniqueTargets = new Map(targets.map(tab => [tab.id, tab]));
  const current = new Map(liveTabs.map(tab => [tab.id, tab]));
  const ids = [];

  for (const target of uniqueTargets.values()) {
    const tab = current.get(target.id);
    if (tab && tab.url === target.url && Boolean(tab.incognito) === Boolean(target.incognito)
      && !hasPendingNavigation(tab) && !protect(tab)) {
      ids.push(tab.id);
    }
  }
  return { ids, skipped: uniqueTargets.size - ids.length };
}
