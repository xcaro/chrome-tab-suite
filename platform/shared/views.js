import { ViewsService } from '@platform/driver';

// Leave stand-alone tabs alone. Only one popup or panel owns the live view.
export function coordinateView() {
  if (ViewsService.isTab()) return;
  navigator.locks.request('tab-suite-open-view', { steal: true }, () => new Promise(() => {}))
    .catch(error => {
      if (error.name === 'AbortError') location.replace('inactive.html');
      else console.warn('Could not coordinate open Tab Suite views', error);
    });
}
