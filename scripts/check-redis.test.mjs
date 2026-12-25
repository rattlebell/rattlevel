import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { testServers, withServerCheck } from './test-servers.mjs';

// Tells which servers it was given, and fails where FAILING_RUN names its folder and the container of its Redis.
const runProgram = `#!/usr/bin/env bash
set -eu
case "$*" in
  "tests redis-server") echo "program $1 $SERVER_CONTAINER" >>"$COMMAND_LOG" ;;
  "examples/toolshed test")
    echo "program $1 $SERVER_CONTAINER $TEST_REDIS_URL \${TEST_DATABASE_URL#*@}" >>"$COMMAND_LOG"
    ;;
  *) exit 1 ;;
esac
[ "$1 $SERVER_CONTAINER" != "\${FAILING_RUN:-}" ]
`;

// The check with this program and the variables.
const buildCheck = (environment) => ({
  script: 'check-redis.sh',
  files: { 'scripts/run-program.sh': runProgram },
  environment,
});

// The Redis in whose network the example runs, and the database it reaches from there.
const exampleServers = 'redis://127.0.0.1/0 172.17.0.2/toolshed?sslmode=disable';

const removed = ['rm postgis.postgis-18-3.6', 'rm redis-6.2', 'rm valkey.valkey-9'];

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
      assert.deepEqual(readCommands('run'), ['run postgis/postgis:18-3.6', 'run redis:6.2', 'run valkey/valkey:9']);
      assert.deepEqual(readCommands('ping', 'statement', 'program'), [
        'ping postgis.postgis-18-3.6 pg_isready',
        'statement postgis.postgis-18-3.6 psql create database toolshed',
        'ping redis-6.2 redis-cli',
        'program tests redis-6.2',
        `program examples/toolshed redis-6.2 ${exampleServers}`,
        'ping valkey.valkey-9 valkey-cli',
        'program tests valkey.valkey-9',
        `program examples/toolshed valkey.valkey-9 ${exampleServers}`,
      ]);
      assert.deepEqual(readCommands('rm').sort(), removed);
    });
  });

  for (const program of ['tests', 'examples/toolshed'])
  {
    it(`names the server on which the program ${program} fails, and still tests the others`, async () =>
    {
      await withServerCheck(buildCheck({ FAILING_RUN: `${program} redis-6.2` }), async ({ waitForExit }) =>
      {
        const { status, stdout, stderr } = await waitForExit();

        assert.notEqual(status, 0);
        assert.match(stderr, /^redis:6\.2: a test failed$/mu);
        assert.equal(stdout, 'valkey/valkey:9: every test passed\n');
      });
    });
  }

  testServers(buildCheck, {
    givenContainers: 'valkey.valkey-7.2 redis-8 postgis.postgis-18-3.6',
    passedOutput: /^valkey\/valkey:7\.2: every test passed\nredis:8: every test passed\n/u,
    refusedCases: [
      {
        name: 'on a container of another database',
        environment: { CONTAINERS: 'postgis.postgis-18-3.6 mysql-9' },
        text: /mysql:9: no server of rattlevel_redis/u,
      },
      {
        name: 'without a container of PostgreSQL',
        environment: { CONTAINERS: 'redis-8' },
        text: /no container of PostgreSQL/u,
      },
    ],
    commandsBeforeEnd: ['inspect postgis.postgis-18-3.6'],
    removed,
  });
});
