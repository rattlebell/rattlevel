import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { startPropReloads } from '../examples/toolshed/frontend/src/propReloads.ts';

// Longer than changes are collected for.
const PAUSE_MS = 1_000;

// A router whose reloads end only when the test says so, and whose visits the test starts and finishes.
const buildRouter = () =>
{
  const reloads = [];
  const listeners = { start: new Set(), finish: new Set() };

  const tellVisit = (event) =>
  {
    for (const listener of listeners[event])
    {
      listener({ detail: { visit: { async: false } } });
    }
  };

  const reload = ({ only, onCancelToken, onSuccess }) =>
  {
    const started = { only: only, isCancelled: false, succeed: onSuccess };

    reloads.push(started);
    onCancelToken({ cancel: () => (started.isCancelled = true) });
  };

  const on = (event, listener) =>
  {
    listeners[event].add(listener);

    return () => listeners[event].delete(listener);
  };

  return {
    router: { reload: reload, on: on },
    reloads: reloads,
    startVisit: () => tellVisit('start'),
    finishVisit: () => tellVisit('finish'),
    readCancelled: () => reloads.map((started) => started.isCancelled),
  };
};

// Starts the reloads over such a router and a clock that stands. hearChange is a change after which the clock goes on.
const startReloads = (test) =>
{
  test.mock.timers.enable({ apis: ['setTimeout'] });

  const fake = buildRouter();
  const propReloads = startPropReloads({ router: fake.router, timer: globalThis, only: ['tools'] });
  const letTimePass = () => test.mock.timers.tick(PAUSE_MS);

  return {
    ...fake,
    propReloads: propReloads,
    letTimePass: letTimePass,
    hearChange: () =>
    {
      propReloads.request();
      letTimePass();
    },
  };
};

describe('the reloads of the props after a change', () =>
{
  it('asks once for changes that come together', (test) =>
  {
    const { propReloads, letTimePass, reloads } = startReloads(test);

    propReloads.request();
    propReloads.request();
    letTimePass();

    assert.deepEqual(reloads.map(({ only }) => only), [['tools']]);
  });

  it('cancels the reload that runs before the next one starts', (test) =>
  {
    const { hearChange, readCancelled } = startReloads(test);

    hearChange();
    hearChange();

    assert.deepEqual(readCancelled(), [true, false]);
  });

  it('cancels the second reload at a visit after the first succeeded, and asks again after the visit', (test) =>
  {
    const { hearChange, letTimePass, reloads, readCancelled, startVisit, finishVisit } = startReloads(test);

    hearChange();
    hearChange();
    reloads[0].succeed();
    startVisit();

    assert.equal(reloads[1].isCancelled, true);

    finishVisit();
    letTimePass();

    assert.deepEqual(readCancelled(), [true, true, false]);
  });

  it('asks for nothing after a visit when the last reload succeeded', (test) =>
  {
    const { hearChange, letTimePass, reloads, readCancelled, startVisit, finishVisit } = startReloads(test);

    hearChange();
    reloads[0].succeed();
    startVisit();
    finishVisit();
    letTimePass();

    assert.deepEqual(readCancelled(), [false]);
  });

  it('waits with a change during a visit until the visit is over', (test) =>
  {
    const { hearChange, letTimePass, reloads, startVisit, finishVisit } = startReloads(test);

    startVisit();
    hearChange();

    assert.equal(reloads.length, 0);

    finishVisit();
    letTimePass();

    assert.equal(reloads.length, 1);
  });

  it('cancels the reload that runs and the one that waits when it stops', (test) =>
  {
    const { propReloads, hearChange, letTimePass, readCancelled } = startReloads(test);

    hearChange();
    propReloads.request();
    propReloads.stop();
    letTimePass();

    assert.deepEqual(readCancelled(), [true]);
  });

  it('asks for nothing once it stopped', (test) =>
  {
    const { propReloads, hearChange, reloads } = startReloads(test);

    propReloads.stop();
    hearChange();

    assert.equal(reloads.length, 0);
  });
});
