import { StorageService } from '@platform';
import { parseRecommendationExclusion } from '@core/recommendations';
import { byId } from '@popup/ui/elements';
import { buildDomainTag } from '@popup/ui/domain-filter';
import { showToast } from '@popup/ui/toast';
import { handleAsync } from '@popup/ui/async';

export function initRecommendationExclusions(onChange: () => void) {
  const form = byId('recommendationExclusionsForm');
  const input = byId('excludedDomainsInput');
  const tags = byId('excludedDomainTags');
  let receivedChange = false;

  async function update(change: Parameters<typeof StorageService.updateRecommendationExclusions>[0]) {
    try {
      await StorageService.updateRecommendationExclusions(change);
      return true;
    } catch {
      showToast('Could not save excluded domains', 'error');
      return false;
    }
  }

  function render(domains: string[]) {
    tags.replaceChildren(
      ...domains.map((domain) =>
        buildDomainTag(
          domain,
          `Remove ${domain} exclusion`,
          handleAsync(async () => {
            if (await update({ remove: domain })) input.focus();
          }),
        ),
      ),
    );
  }

  function reportError(message: string) {
    input.setCustomValidity(message);
    input.reportValidity();
  }

  form.addEventListener(
    'submit',
    handleAsync(async (event) => {
      event.preventDefault();
      const raw = input.value;
      const add = [];
      for (const token of raw.split(/[,\n]/)) {
        const entry = token.trim();
        if (!entry) continue;
        const rule = parseRecommendationExclusion(entry);
        if (!rule)
          return reportError(`Invalid entry “${entry}”. Use a domain or a path like google.com/search.`);
        add.push(rule.domain + rule.path);
      }
      if (!add.length) return reportError('Enter a domain with an optional path.');
      if ((await update({ add })) && input.value === raw) {
        input.value = '';
        input.focus();
      }
    }),
  );
  input.addEventListener('input', () => input.setCustomValidity(''));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  StorageService.onRecommendationExclusionsChanged((domains) => {
    receivedChange = true;
    render(domains);
    onChange();
  });
  StorageService.getRecommendationExclusions()
    .then((domains) => {
      if (!receivedChange) render(domains);
    })
    .catch(() => showToast('Could not load excluded domains', 'error'));
}
