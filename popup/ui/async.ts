import { errorMessage, showToast } from './toast.ts';

export function reportUiError(error: unknown) {
  showToast(errorMessage(error), 'error');
}

// DOM events do not observe a returned promise. Keep rejection handling at the UI boundary.
export function handleAsync<Args extends unknown[]>(
  action: (...args: Args) => Promise<unknown>,
): (...args: Args) => void {
  return (...args) => {
    action(...args).catch(reportUiError);
  };
}
