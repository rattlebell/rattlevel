import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { hearToolChanges } from '../examples/toolshed/frontend/src/toolChanges.ts';

// A channel whose events the test tells, and the number of reloads that a page over it asked for so far.
const openPage = () =>
{
  const listeners = new Map();
  let reloads = 0;

  const channel = {
    listen: (event, listener) => listeners.set(event, listener),
    subscribed: (listener) => listeners.set('subscribed', listener),
  };

  hearToolChanges(channel, () => (reloads += 1));

  return {
    tell: (event) => listeners.get(event)?.(),
    countReloads: () => reloads,
  };
};

describe('what a page hears of its tools', () =>
{
  it('asks for a reload at each change', () =>
  {
    const { tell, countReloads } = openPage();

    tell('.tool.changed');
    tell('.tool.changed');

    assert.equal(countReloads(), 2);
  });

  it('asks for no reload when the channel is subscribed for the first time', () =>
  {
    const { tell, countReloads } = openPage();

    tell('subscribed');

    assert.equal(countReloads(), 0);
  });

  it('asks for a reload each time the channel is subscribed again', () =>
  {
    const { tell, countReloads } = openPage();

    tell('subscribed');
    tell('subscribed');

    assert.equal(countReloads(), 1);

    tell('subscribed');

    assert.equal(countReloads(), 2);
  });
});
