import type { router } from '@inertiajs/react';

// How long further changes join the reload of the first one.
const COLLECT_MS = 200;

type PropReloads = { request: () => void; stop: () => void };

// Inertia takes the answer of a reload although the filter in the address changed meanwhile. So no reload runs beside a
// visit: one that is under way ends, and is asked for again after the visit. Nor does one run beside another, whose
// answer may come last and be the older one.
//
// The test of this file runs it in Node.js as it stands, so it imports types alone.
export const startPropReloads = (params: {
  router: Pick<typeof router, 'reload' | 'on'>;
  timer: Pick<Window, 'setTimeout' | 'clearTimeout'>;
  only: string[];
}): PropReloads => {
  let isStopped = false;
  let isStale = false;
  let runningVisits = 0;
  let timeout: number | null = null;
  let cancelReload: (() => void) | null = null;

  const reloadProps = () => {
    timeout = null;

    if (runningVisits > 0) {
      return;
    }

    cancelReload?.();
    isStale = false;

    let cancelThisReload: (() => void) | null = null;

    params.router.reload({
      only: params.only,
      onCancelToken: (token) => {
        cancelThisReload = token.cancel;
        cancelReload = token.cancel;
      },
      onSuccess: () => {
        // An answer that is here already cannot be cancelled, so this one may succeed after the next reload started.
        if (cancelReload === cancelThisReload) {
          cancelReload = null;
        }
      },
    });
  };

  const request = () => {
    // A channel that the page left before it was subscribed keeps its listeners, and the next page may take it up.
    if (isStopped) {
      return;
    }

    isStale = true;
    timeout ??= params.timer.setTimeout(reloadProps, COLLECT_MS);
  };

  const stopHearingStart = params.router.on('start', ({ detail: { visit } }) => {
    if (visit.async) {
      return;
    }

    runningVisits += 1;

    if (cancelReload !== null) {
      cancelReload();
      cancelReload = null;
      isStale = true;
    }
  });

  const stopHearingFinish = params.router.on('finish', ({ detail: { visit } }) => {
    if (visit.async) {
      return;
    }

    // The visit that brought this page finishes here too, and nobody counted its start.
    runningVisits = Math.max(0, runningVisits - 1);

    if (isStale && runningVisits === 0) {
      request();
    }
  });

  const stop = () => {
    isStopped = true;
    stopHearingStart();
    stopHearingFinish();
    cancelReload?.();

    if (timeout !== null) {
      params.timer.clearTimeout(timeout);
    }
  };

  return { request: request, stop: stop };
};
