import { router, socketId, usePage } from '@inertiajs/react';
import Echo from 'laravel-echo';
import Pusher from 'pusher-js';
import { useEffect } from 'react';

import { startPropReloads } from './propReloads';
import { hearToolChanges } from './toolChanges';

let openedEcho: Echo<'pusher'> | null = null;

// The page that caused a change says so by the header `X-Socket-ID`, and does not hear of it.
socketId.resolveUsing(() => openedEcho?.socketId() ?? null);

const openEcho = (key: string): Echo<'pusher'> => {
  const { hostname, port, protocol } = window.location;

  openedEcho ??= new Echo({
    broadcaster: 'pusher',
    Pusher: Pusher,
    key: key,
    cluster: '',
    wsHost: hostname,
    wsPort: Number(port) || 80,
    wssPort: Number(port) || 443,
    forceTLS: protocol === 'https:',
    enabledTransports: ['ws', 'wss'],
  });

  return openedEcho;
};

export const useToolChanges = (shed: number, only: string[]): void => {
  const key = usePage().props.broadcast_key;
  // A caller writes the names in place, so the list is another one at each render.
  const names = only.join(',');

  useEffect(() => {
    const echo = openEcho(key);
    const reloads = startPropReloads({ router: router, timer: window, only: names.split(',') });
    hearToolChanges(echo.private(`sheds.${shed}`), reloads.request);

    return () => {
      echo.leave(`sheds.${shed}`);
      reloads.stop();
    };
  }, [key, shed, names]);
};
