import { closeDuplicateGroups, closeEntireDuplicateGroup } from '@application/dedupe-tabs';
import { closeManagerGroup } from '@application/manage-tabs';
import { closeRecommendedTabs, saveAndCloseRecommendedTabs } from '@application/recommend-tabs';
import { saveVault } from '@application/save-vault';
import { closeTabBranch, saveTabBranch } from '@application/tab-branch';
import { createFilterState } from '@core/filters';
import { registerCommands } from '@platform';
import { queueDedup } from '@background/operations';

/** Rebuild filter state from the request and run confirmed tab operations in the worker. */
export function registerTabActions() {
  registerCommands({
    'save-vault': ({ filters, folderName, skipDupes, skipPinned, closeTabs }, onProgress) => {
      if (!Array.isArray(filters)) throw new Error('Missing Vault filters.');
      return saveVault({
        filterState: createFilterState(filters),
        folderName,
        skipDupes,
        skipPinned,
        closeTabs,
        onProgress,
      });
    },
    'close-manager-tabs': ({ tabs, windows }) => closeManagerGroup(tabs, windows),
    'close-duplicates': ({ groups, keepNewest }) =>
      queueDedup(() => closeDuplicateGroups(groups, { keepNewest })),
    'close-duplicate-group': ({ tabs }) => closeEntireDuplicateGroup(tabs),
    'close-branch': ({ tabs }) => closeTabBranch(tabs),
    'save-branch': async ({ tabs }) => [...(await saveTabBranch(tabs)).values()],
    'review-tabs': ({ confirmed, saveFirst }) =>
      saveFirst ? saveAndCloseRecommendedTabs(confirmed) : closeRecommendedTabs(confirmed),
  });
}
