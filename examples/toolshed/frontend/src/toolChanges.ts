import type { Channel } from 'laravel-echo';

// The server does not send again what a page missed while its socket was away. The channel is subscribed again once the
// socket is back, so the page asks for its props then. It does not at the first time, since a reload takes the text of
// the status off the page.
//
// The test of this file runs it in Node.js as it stands, so it imports types alone.
export const hearToolChanges = (
  channel: Pick<Channel, 'listen' | 'subscribed'>,
  requestReload: () => void,
): void => {
  let wasSubscribed = false;

  channel.listen('.tool.changed', requestReload);
  channel.subscribed(() => {
    if (wasSubscribed) {
      requestReload();
    }

    wasSubscribed = true;
  });
};
