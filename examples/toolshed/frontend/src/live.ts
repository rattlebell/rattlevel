import { router, socketId, usePage } from '@inertiajs/react';
import Echo from 'laravel-echo';
import Pusher from 'pusher-js';
import { useEffect } from 'react';

// How long further changes join the reload of the first one.
const COLLECT_MS = 200;

let openedEcho: Echo<'pusher'> | null = null;

// The page that caused a change says so by the header `X-Socket-ID`, and does not hear of it.
socketId.resolveUsing(() => openedEcho?.socketId() ?? null);

const openEcho = (key: string): Echo<'pusher'> => {
  const { hostname, port, protocol } = window.location;

  openedEcho ??= new Echo({
    broadcaster: 'pusher',
    Pusher,
    key,
    cluster: '',
    wsHost: hostname,
    wsPort: Number(port) || 80,
    wssPort: Number(port) || 443,
    forceTLS: protocol === 'https:',
    enabledTransports: ['ws', 'wss'],
  });

  return openedEcho;
};

type PropReloads = { request: () => void; stop: () => void };

// Inertia takes the answer of a reload although the filter in the address changed meanwhile. So no reload runs beside a
// visit: one that is under way ends, and is asked for again after the visit.
const startPropReloads = (only: string[]): PropReloads => {
  let isStale = false;
  let runningVisits = 0;
  let timer: number | null = null;
  let cancelReload: (() => void) | null = null;

  const reloadProps = () => {
    timer = null;

    if (runningVisits > 0) {
      return;
    }

    isStale = false;
    router.reload({
      only,
      onCancelToken: (token) => {
        cancelReload = token.cancel;
      },
      onSuccess: () => {
        cancelReload = null;
      },
    });
  };

  const request = () => {
    isStale = true;
    timer ??= window.setTimeout(reloadProps, COLLECT_MS);
  };

  const stopHearingStart = router.on('start', ({ detail: { visit } }) => {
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

  const stopHearingFinish = router.on('finish', ({ detail: { visit } }) => {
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
    stopHearingStart();
    stopHearingFinish();
    cancelReload?.();

    if (timer !== null) {
      window.clearTimeout(timer);
    }
  };

  return { request, stop };
};

export const useToolChanges = (shed: number, only: string[]): void => {
  const key = usePage().props.broadcast_key;
  // A caller writes the names in place, so the list is another one at each render.
  const names = only.join(',');

  useEffect(() => {
    const echo = openEcho(key);
    const reloads = startPropReloads(names.split(','));
    echo.private(`sheds.${shed}`).listen('.tool.changed', reloads.request);

    return () => {
      echo.leave(`sheds.${shed}`);
      reloads.stop();
    };
  }, [key, shed, names]);
};
