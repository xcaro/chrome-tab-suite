// IDs in the shared popup and side panel document (app.html).
type IdsByTag = {
  div:
    | 'logoIcon'
    | 'gWindowsOpen'
    | 'gTabsOpen'
    | 'gDupCount'
    | 'panel-closer'
    | 'closerDomainTags'
    | 'closerFilterHint'
    | 'closerWindowFilterRow'
    | 'closerWindowTags'
    | 'closerList'
    | 'panel-vault'
    | 'vaultDomainTags'
    | 'vaultMatchSection'
    | 'vaultMatchList'
    | 'progressFill'
    | 'panel-dedup'
    | 'dedupDomainTags'
    | 'dedupFilterHint'
    | 'dupList'
    | 'keepModeLabel'
    | 'panel-recommendations'
    | 'recommendationsDomainTags'
    | 'recommendationsExclusionNotice'
    | 'recommendationsList'
    | 'panel-settings'
    | 'managerViewHelp'
    | 'settingsAutoStatus'
    | 'recommendationsViewHelp'
    | 'excludedDomainTags'
    | 'mergeTargetDetails'
    | 'mergeSources'
    | 'mergeNotice'
    | 'toast';
  span:
    | 'closerFilterBadge'
    | 'windowFilterLabel'
    | 'tabSortStatus'
    | 'closerListLabel'
    | 'closerBadge'
    | 'managerView'
    | 'vaultFilterBadge'
    | 'vaultMatchBadge'
    | 'dedupFilterBadge'
    | 'dupBadge'
    | 'recommendationsHiddenCount'
    | 'recommendationsBadge'
    | 'recommendationsView'
    | 'mergeSourceLabel';
  input:
    | 'closerDomainInput'
    | 'closerHostOnlyToggle'
    | 'closerBlankOnlyToggle'
    | 'vaultDomainInput'
    | 'folderName'
    | 'skipDupes'
    | 'closeTabs'
    | 'skipPinned'
    | 'dedupDomainInput'
    | 'keepModeToggle'
    | 'recommendationsDomainInput'
    | 'settingsAutoDetect';
  button:
    | 'closerAddDomainBtn'
    | 'sortTabs'
    | 'openMerge'
    | 'undoTabSort'
    | 'btnNewWindow'
    | 'btnCloserCloseAll'
    | 'vaultAddDomainBtn'
    | 'saveBtn'
    | 'dedupAddDomainBtn'
    | 'btnDedupeClose'
    | 'btnDedupeScan'
    | 'recommendationsAddDomainBtn'
    | 'manageRecommendationExclusions'
    | 'recommendationsRefresh'
    | 'recommendationsClose'
    | 'recommendationsSave'
    | 'mergeDismiss'
    | 'mergeSelectAll'
    | 'mergeCancel'
    | 'mergeSubmit'
    | 'branchSave'
    | 'branchClose'
    | 'closeTabsAction'
    | 'recommendationsConfirmAction';
  p:
    | 'recommendationsSelection'
    | 'recommendationsResult'
    | 'excludedDomainsHelp'
    | 'branchNote'
    | 'closeTabsNote'
    | 'moveWindowNote'
    | 'recommendationsConfirmNote';
  select:
    | 'settingsUiMode'
    | 'settingsTheme'
    | 'settingsManagerView'
    | 'settingsRecommendationsView'
    | 'mergeTarget'
    | 'tabSortWindow';
  form: 'recommendationExclusionsForm';
  textarea: 'excludedDomainsInput';
  dialog:
    | 'mergeDialog'
    | 'tabSortDialog'
    | 'branchDialog'
    | 'closeTabsConfirm'
    | 'moveWindowConfirm'
    | 'recommendationsConfirm';
  h2:
    | 'mergeTitle'
    | 'tabSortTitle'
    | 'branchTitle'
    | 'closeTabsTitle'
    | 'moveWindowTitle'
    | 'recommendationsConfirmTitle';
  strong: 'mergeTotal';
  ul: 'branchTabs';
};

export type PopupElements = {
  [Tag in keyof IdsByTag as IdsByTag[Tag]]: HTMLElementTagNameMap[Tag];
};
