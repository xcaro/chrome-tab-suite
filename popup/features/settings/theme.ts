import { StorageService } from '@platform';
import { byId } from '@popup/ui/elements';
import { handleAsync } from '@popup/ui/async';

export function initTheme() {
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  let systemThemeListener: ((event: MediaQueryListEvent) => void) | null = null;
  function applyTheme(theme: string) {
    const prefersDark = darkQuery.matches;
    const useDark = theme === 'dark' || (theme === 'system' && prefersDark);
    document.body.classList.toggle('light-mode', !useDark);

    if (systemThemeListener) {
      darkQuery.removeEventListener('change', systemThemeListener);
      systemThemeListener = null;
    }
    if (theme === 'system') {
      systemThemeListener = (e) => {
        document.body.classList.toggle('light-mode', !e.matches);
      };
      darkQuery.addEventListener('change', systemThemeListener);
    }
  }

  const themeSelect = byId('settingsTheme');
  if (themeSelect) {
    themeSelect.addEventListener(
      'change',
      handleAsync(async () => {
        const theme = themeSelect.value;
        await StorageService.setTheme(theme);
        applyTheme(theme);
      }),
    );
  }

  return (theme: string) => {
    themeSelect.value = theme;
    applyTheme(theme);
  };
}
