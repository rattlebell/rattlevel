import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { testServers, withServerCheck } from './test-servers.mjs';

// Tells which server it was given, and fails on the one that FAILING_CONTAINER names.
const runProgram = `#!/usr/bin/env bash
set -eu
[ "$*" = "tests redis-server" ]
echo "program $SERVER_CONTAINER" >>"$COMMAND_LOG"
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
      const { status, stdout, stderr } = await waitForExit();

      assert.deepEqual({ status, stderr }, { status: 0, stderr: '' });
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

  it('names the server whose tests fail, and still tests the others', async () =>
  {
    await withServerCheck(buildCheck({ FAILING_CONTAINER: 'redis-6.2' }), async ({ waitForExit }) =>
    {
      const { status, stdout, stderr } = await waitForExit();

      assert.notEqual(status, 0);
      assert.match(stderr, /^redis:6\.2: a test failed$/mu);
      assert.equal(stdout, 'valkey/valkey:9: every test passed\n');
    });
  });

  testServers(buildCheck, {
    givenContainers: 'valkey.valkey-7.2 redis-8',
    passedOutput: /^valkey\/valkey:7\.2: every test passed\nredis:8: every test passed\n/u,
    refusedCases: [
      {
        name: 'on a container of a database',
        environment: { CONTAINERS: 'mysql-9' },
        text: /mysql:9: no server of rattlevel_redis/u,
      },
    ],
    commandsBeforeEnd: ['inspect redis-6.2'],
    removed: ['rm redis-6.2', 'rm valkey.valkey-9'],
  });
});
