export function hasPendingNavigation(tab) {
  return Boolean(tab.pendingUrl && tab.pendingUrl !== tab.url);
}

export function planTabEdgeMove(targets, windowTabs, edge) {
  if (edge !== 'left' && edge !== 'right') throw new Error('Unknown window edge');
  const expected = new Map(targets.map(tab => [tab.id, tab]));
  const matches = windowTabs.filter(tab => {
    const target = expected.get(tab.id);
    return target && target.url === tab.url && target.windowId === tab.windowId
      && !tab.pinned && !hasPendingNavigation(tab);
  }).sort((a, b) => a.index - b.index);

  const start = edge === 'left'
    ? windowTabs.filter(tab => tab.pinned).length
    : windowTabs.length - matches.length;
  const alreadyAtEdge = matches.every((tab, offset) => tab.index === start + offset);
  return {
    ids: alreadyAtEdge ? [] : matches.map(tab => tab.id),
    index: edge === 'left' ? start : -1,
    skipped: expected.size - matches.length,
  };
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
