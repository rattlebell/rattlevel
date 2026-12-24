import assert from 'node:assert/strict';
import { EventEmitter, on } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';

import Echo from 'laravel-echo';
import Pusher from 'pusher-js';

// What the published clients of the protocol of Pusher Channels, pusher-js and laravel-echo, do with the application
// `broadcast` of the test program, whose channels and routes stand in tests/src/rattlevel_broadcast/processes.rt. It
// holds that they work unchanged, which no client of the tests can hold.

// The key of the application, which a page knows.
const APP_KEY = '278d425bdf160c739803';
const STEP_DEADLINE_MS = 5000;

const requestFromPage = async (port, path, options) =>
{
  const answer = await fetch(`http://127.0.0.1:${port}${path}`, options);

  if (!answer.ok)
  {
    throw new Error(`the answer was a ${answer.status}`);
  }

  return answer;
};

// The sessions of the application end with it, so a page logs in anew for each proof. The cookie and the header are
// those that a browser writes.
const askForProof = async (port, user, { socketId, channelName }) =>
{
  const login = await requestFromPage(port, `/login/${user}`);
  const answer = await requestFromPage(port, '/broadcasting/auth', {
    method: 'POST',
    headers: { cookie: login.headers.get('set-cookie').split(';')[0], 'sec-fetch-site': 'same-origin' },
    body: new URLSearchParams({ socket_id: socketId, channel_name: channelName }),
  });

  return answer.json();
};

const openPage = (port, user, abortSignal) =>
{
  const emitter = new EventEmitter();
  const pusher = new Pusher(APP_KEY, {
    // The client refuses to start without one, and asks the host all the same.
    cluster: '',
    wsHost: '127.0.0.1',
    wsPort: port,
    forceTLS: false,
    enabledTransports: ['ws'],
    channelAuthorization: {
      customHandler: (wanted, answer) =>
      {
        askForProof(port, user, wanted).then(
          (proof) => answer(null, proof),
          (error) => answer(error, null),
        );
      },
    },
  });

  return {
    user,
    pusher,
    echo: new Echo({ broadcaster: 'pusher', client: pusher }),
    tell: (...heard) => emitter.emit('heard', ...heard),
    everything: on(emitter, 'heard', { signal: abortSignal }),
  };
};

// Subscribes by pusher-js, and tells what the page hears of these events.
const listen = (page, channelName, ...eventNames) =>
{
  const channel = page.pusher.subscribe(channelName);

  for (const eventName of eventNames)
  {
    channel.bind(eventName, (data, metadata) => page.tell(channelName, eventName, data, metadata?.user_id));
  }

  return channel;
};

const hearNext = async (page) =>
{
  const next = await Promise.race([page.everything.next(), sleep(STEP_DEADLINE_MS, undefined, { ref: false })]);

  if (next === undefined)
  {
    throw new Error(`the page of user ${page.user} hears nothing more`);
  }

  return next.value;
};

const expectHeard = async (page, ...expected) =>
{
  const heard = await hearNext(page);

  assert.deepStrictEqual(heard.slice(0, expected.length), expected, `the page of user ${page.user} heard this:`);
};

const payOrder = (port, order, causingPage) =>
  requestFromPage(port, `/orders/${order}/pay`, {
    method: 'POST',
    headers: causingPage === undefined ? {} : { 'x-socket-id': causingPage.pusher.connection.socket_id },
  });

const meetInRoom = async (first, second) =>
{
  const room = listen(first, 'presence-rooms.1', 'pusher:member_added', 'pusher:member_removed', 'client-typing');

  room.bind('pusher:subscription_succeeded', ({ count, me }) => first.tell('presence-rooms.1', 'here', { count, me }));
  await expectHeard(first, 'presence-rooms.1', 'here', { count: 1, me: { id: '1', info: { name: 'user 1' } } });

  const sameRoom = second.echo
    .join('rooms.1')
    .here((members) => second.tell('here', members))
    .listenForWhisper('typing', (data) => second.tell('whisper', data));

  await expectHeard(second, 'here', [{ name: 'user 1' }, { name: 'user 2' }]);
  await expectHeard(first, 'presence-rooms.1', 'pusher:member_added', { id: '2', info: { name: 'user 2' } });

  room.trigger('client-typing', { line: 1 });
  await expectHeard(second, 'whisper', { line: 1 });
  sameRoom.whisper('typing', { line: 2 });
  await expectHeard(first, 'presence-rooms.1', 'client-typing', { line: 2 }, '2');

  return sameRoom;
};

const hearOrders = async (port, first, second, sameRoom) =>
{
  listen(first, 'private-orders.1', 'pusher:subscription_succeeded', 'order.paid');
  await expectHeard(first, 'private-orders.1', 'pusher:subscription_succeeded');
  listen(first, 'sales', 'pusher:subscription_succeeded', 'order.paid');
  await expectHeard(first, 'sales', 'pusher:subscription_succeeded');

  second.echo.private('orders.1').error((fault) => second.tell('refused', fault));
  await expectHeard(second, 'refused', { type: 'AuthError', error: 'the answer was a 403' });
  second.echo
    .channel('sales')
    .subscribed(() => second.tell('subscribed'))
    .listen('.order.paid', (data) => second.tell('paid', data));
  await expectHeard(second, 'subscribed');

  await payOrder(port, 1);
  await expectHeard(second, 'paid', { order: 1 });
  await expectHeard(first, 'private-orders.1', 'order.paid', { order: 1 });
  await expectHeard(first, 'sales', 'order.paid', { order: 1 });

  // The page that caused an event does not hear it: the next thing it hears is what the other one says behind it.
  await payOrder(port, 1, first);
  await expectHeard(second, 'paid', { order: 1 });
  sameRoom.whisper('typing', { line: 3 });
  await expectHeard(first, 'presence-rooms.1', 'client-typing', { line: 3 }, '2');
};

// The page subscribes to all its channels again by itself, each with a new proof.
const comeBack = async (port, first, restart) =>
{
  const earlierSocketId = first.pusher.connection.socket_id;

  await restart();

  const channelNames = [];

  for (let count = 0; count < 3; count += 1)
  {
    const [channelName] = await hearNext(first);

    channelNames.push(channelName);
  }

  assert.deepStrictEqual(channelNames.toSorted(), ['presence-rooms.1', 'private-orders.1', 'sales']);
  assert.notStrictEqual(first.pusher.connection.socket_id, earlierSocketId);
  await payOrder(port, 1);
  await expectHeard(first, 'private-orders.1', 'order.paid', { order: 1 });
  await expectHeard(first, 'sales', 'order.paid', { order: 1 });
};

// Two users visit the application at the port. `restart` ends it by a signal and starts it anew at the same port.
export const drivePusher = async (port, restart, abortSignal) =>
{
  const [first, second] = [1, 2].map((user) => openPage(port, user, abortSignal));

  try
  {
    const sameRoom = await meetInRoom(first, second);

    await hearOrders(port, first, second, sameRoom);
    second.pusher.disconnect();
    await expectHeard(first, 'presence-rooms.1', 'pusher:member_removed', { id: '2', info: { name: 'user 2' } });
    await comeBack(port, first, restart);
  }
  finally
  {
    first.pusher.disconnect();
    second.pusher.disconnect();
  }
};
