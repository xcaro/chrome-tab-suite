import assert from 'node:assert/strict';
import test from 'node:test';
import type { ManagerView, RecommendationsView } from '@platform/contracts';
import { byId } from '@popup/ui/elements';
import { bindViewControls } from '@popup/ui/view-controls';
import { extension, settle } from '../helpers/extension.ts';
import { installGlobal, required } from '../helpers/fixtures.ts';

void test('a sync event before the first preference read wins and the current view does not save again', async (t) => {
  const { get } = extension(t, []);
  const changes: ManagerView[] = [];
  const saves: string[] = [];
  const load = bindViewControls<ManagerView>(
    byId('settingsManagerView'),
    byId('managerView'),
    async (view) => {
      saves.push(view);
    },
    (listener) => listener('tree'),
    (view) => changes.push(view),
  );
  load('list');
  const [list, tree] = get('managerView').children;
  assert.ok(list && tree);
  assert.equal(list['aria-pressed'], 'false');
  assert.equal(tree['aria-pressed'], 'true');
  tree.click();
  await settle();
  assert.equal(get('settingsManagerView').value, 'tree');
  assert.deepEqual(changes, ['tree']);
  assert.deepEqual(saves, []);
});

void test('a rejected save restores the most recent synchronized view and unlocks the select', async (t) => {
  const { get } = extension(t, []);
  const select = byId('settingsRecommendationsView');
  const gate = Promise.withResolvers<void>();
  let sync: ((view: RecommendationsView) => void) | undefined;
  const changes: RecommendationsView[] = [];
  const load = bindViewControls<RecommendationsView>(
    select,
    byId('recommendationsView'),
    () => gate.promise,
    (listener) => {
      sync = listener;
    },
    (view) => changes.push(view),
  );
  load('priority');
  select.value = 'domain';
  select.dispatchEvent(new Event('change'));
  assert.ok(select.disabled);
  required(sync)('domain');
  gate.reject(new Error('storage unavailable'));
  await settle();
  assert.equal(select.disabled, false);
  assert.equal(select.value, 'domain');
  assert.equal(required(get('recommendationsView').children[1])['aria-pressed'], 'true');
  assert.deepEqual(changes, ['priority', 'domain']);
  assert.match(get('toast').textContent, /Could not save/);
});

void test('a missing required popup control reports its ID at lookup', (t) => {
  installGlobal(t, 'document', { getElementById: () => null });
  assert.throws(() => byId('sortTabs'), /Missing required popup element #sortTabs/);
});
