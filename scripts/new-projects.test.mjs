import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import { gatherFaults, run } from './new-projects.mjs';

const failAtOnce = async (message) =>
{
  throw new Error(message);
};

describe('gatherFaults', () =>
{
  it('gives a fault only once the tasks beside it have ended', async () =>
  {
    let hasEnded = false;
    const endLater = async () =>
    {
      await sleep(50);
      hasEnded = true;
    };

    assert.deepEqual(await gatherFaults([failAtOnce('the first'), endLater()]), ['the first']);
    assert.equal(hasEnded, true);
  });

  it('names every task that failed', async () =>
  {
    const failLater = async () =>
    {
      await sleep(10);
      await failAtOnce('the second');
    };

    assert.deepEqual(await gatherFaults([failAtOnce('the first'), failLater()]), ['the first', 'the second']);
  });
});

describe('run', () =>
{
  it('names a program that is not there', async () =>
  {
    await assert.rejects(run('no-such-program', [], tmpdir()), (error) =>
    {
      assert.match(error.message, /^no-such-program failed in .* with ENOENT:/u);
      assert.equal(error.cause.code, 'ENOENT');

      return true;
    });
  });

  it('names the signal that ended a program', async () =>
  {
    await assert.rejects(run('sh', ['-c', 'kill -KILL $$'], tmpdir()), /with SIGKILL:/u);
  });

  it('gives the exit code and the output of a program that failed', async () =>
  {
    await assert.rejects(run('sh', ['-c', 'echo told; echo warned >&2; exit 3'], tmpdir()), /with 3:\ntold\nwarned\n/u);
  });
});
