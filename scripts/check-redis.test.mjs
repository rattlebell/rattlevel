import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { assertRemovedWhenEnded, withServerCheck } from './test-servers.mjs';

// Tells which server it was given, and fails on the one that FAILING_CONTAINER names.
const runProgram = `#!/usr/bin/env bash
set -eu
[ "$*" = "tests redis-server" ]
echo "program $SERVER_CONTAINER" >>"$DOCKER_LOG"
[ "$SERVER_CONTAINER" != "\${FAILING_CONTAINER:-}" ]
`;

// The check with this program and the variables.
const buildCheck = (environment) => ({
  script: 'check-redis.sh',
  files: { 'scripts/run-program.sh': runProgram },
  environment,
});

describe('check-redis.sh', () =>
{
  it('starts the images of its job alone, tests each server in turn, and removes the containers', async () =>
  {
    await withServerCheck(buildCheck({}), async ({ waitForExit, readCommands }) =>
    {
      const { stdout, stderr, hasPassed } = await waitForExit();

      assert.deepEqual({ stderr, hasPassed }, { stderr: '', hasPassed: true });
      assert.deepEqual(stdout.trimEnd().split('\n'), [
        'redis:6.2: every test passed',
        'valkey/valkey:9: every test passed',
        'check-redis.sh: every server passed',
      ]);
      assert.deepEqual(readCommands('run'), ['run redis:6.2', 'run valkey/valkey:9']);
      assert.deepEqual(readCommands('ping', 'program'), [
        'ping redis-6.2 redis-cli',
        'program redis-6.2',
        'ping valkey.valkey-9 valkey-cli',
        'program valkey.valkey-9',
      ]);
      assert.deepEqual(readCommands('rm').sort(), ['rm redis-6.2', 'rm valkey.valkey-9']);
    });
  });

  it('takes the containers it is given, and leaves them', async () =>
  {
    const check = buildCheck({ CI: 'true', CONTAINERS: 'valkey.valkey-7.2 redis-8' });

    await withServerCheck(check, async ({ waitForExit, readCommands }) =>
    {
      const { stderr, hasPassed } = await waitForExit();

      assert.deepEqual({ stderr, hasPassed }, { stderr: '', hasPassed: true });
      assert.deepEqual(readCommands('program'), ['program valkey.valkey-7.2', 'program redis-8']);
      assert.deepEqual(readCommands('run', 'rm'), []);
    });
  });

  it('names the server whose tests fail, and still tests the others', async () =>
  {
    await withServerCheck(buildCheck({ FAILING_CONTAINER: 'redis-6.2' }), async ({ waitForExit }) =>
    {
      const { stdout, stderr, hasPassed } = await waitForExit();

      assert.ok(!hasPassed);
      assert.match(stderr, /^redis:6\.2: a test failed$/mu);
      assert.equal(stdout, 'valkey/valkey:9: every test passed\n');
    });
  });

  const refusedCases = [
    { name: 'in CI without a container', environment: { CI: 'true', CONTAINERS: '' }, text: /CONTAINERS is empty/u },
    {
      name: 'on a container of a database',
      environment: { CONTAINERS: 'mysql-9' },
      text: /mysql:9: no server of rattlevel_redis/u,
    },
  ];

  for (const testCase of refusedCases)
  {
    it(`fails ${testCase.name}`, async () =>
    {
      await withServerCheck(buildCheck(testCase.environment), async ({ waitForExit }) =>
      {
        const { stderr, hasPassed } = await waitForExit();

        assert.match(stderr, testCase.text);
        assert.ok(!hasPassed);
      });
    });
  }

  it('removes its containers when it is ended before a server answers', async () =>
  {
    await assertRemovedWhenEnded(
      buildCheck({ IS_SERVER_SILENT: 'true' }),
      ['inspect redis-6.2'],
      ['rm redis-6.2', 'rm valkey.valkey-9'],
    );
  });
});
