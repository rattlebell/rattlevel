import assert from 'node:assert/strict';
import { it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import { withTestScript } from './release/test-repository.mjs';

// A docker whose containers are named by their image, and in which the commands that a check runs are answered: the
// question whether the server is there, and the statement that makes a database.
const docker = `#!/usr/bin/env bash
set -eu
command=$1
echo "$command \${*: -1}" >>"$COMMAND_LOG"
case $command in
  run)
    sleep "\${START_SECONDS:-0}"
    while [ "$1" != --cidfile ]; do shift; done
    printf '%s' "\${*: -1}" | tr ':/' '-.' >"$2"
    ;;
  inspect)
    case $* in
      *IPAddress*) printf '%s\\n' 172.17.0.2 172.18.0.2 ;;
      *) printf '%s\\n' "\${*: -1}" | sed 's/^\\([^-.]*\\)\\./\\1\\//; s/-/:/' ;;
    esac
    ;;
  exec)
    [ -z "\${IS_SERVER_SILENT:-}" ] || exit 1
    shift
    [ "$1" != --env ] || shift 2
    case "\${*: -1}" in
      "create database"*) echo "statement $1 $2 \${*: -1}" >>"$COMMAND_LOG" ;;
      *)
        echo "ping $1 $2" >>"$COMMAND_LOG"
        echo PONG
        ;;
    esac
    ;;
esac
`;

// Two jobs with servers, of which a check may start those of its own alone, and one without.
const workflow = `
on:
  pull_request:

jobs:
  check:
    # The databases.
    services:
      postgres_newest:
        image: postgis/postgis:18-3.6
      mysql_newest:
        image: mysql:9
    steps:
      - run: scripts/check-databases.sh

  redis:
    services:
      postgres:
        image: postgis/postgis:18-3.6
      redis_oldest:
        image: redis:6.2
      valkey_newest:
        image: valkey/valkey:9
    steps:
      - run: scripts/check-redis.sh

  verified-build:
    steps:
      - run: scripts/check-verified-build.sh
`;

// Starts the check, a script by its name, in a repository of its own, with this docker and the files, and hands it to
// the test.
export const withServerCheck = (check, testRun) =>
  withTestScript(
    { '.github/workflows/ci.yml': workflow, 'bin/docker': docker, ...check.files },
    [`scripts/${check.script}`],
    check.environment,
    testRun,
  );

// Ends the check once docker ran the commands, and holds it to the removal of the containers.
export const assertRemovedWhenEnded = (check, commands, removed) =>
{
  return withServerCheck(check, async ({ endRun, waitForExit, readCommands }) =>
  {
    while (!commands.every((command) => readCommands('run', 'inspect').includes(command)))
    {
      await sleep(20);
    }

    endRun();

    const { status } = await waitForExit();

    assert.notEqual(status, 0);
    assert.deepEqual(readCommands('rm').sort(), removed);
  });
};

// Registers the cases of what every check takes from servers.sh, and those the check refuses beside them. buildCheck
// gives the check with the variables.
export const testServers = (
  buildCheck,
  { givenContainers, passedOutput, refusedCases, commandsBeforeEnd, removed },
) =>
{
  it('takes the containers it is given, and leaves them', async () =>
  {
    const check = buildCheck({ CI: 'true', CONTAINERS: givenContainers });

    await withServerCheck(check, async ({ waitForExit, readCommands }) =>
    {
      const { status, stdout, stderr } = await waitForExit();

      assert.deepEqual({ status, stderr }, { status: 0, stderr: '' });
      assert.match(stdout, passedOutput);
      assert.deepEqual(readCommands('run', 'rm'), []);
    });
  });

  const withoutContainer = {
    name: 'in CI without a container',
    environment: { CI: 'true', CONTAINERS: '' },
    text: /CONTAINERS is empty/u,
  };

  for (const testCase of [withoutContainer, ...refusedCases])
  {
    it(`fails ${testCase.name}`, async () =>
    {
      await withServerCheck(buildCheck(testCase.environment), async ({ waitForExit }) =>
      {
        const { status, stderr } = await waitForExit();

        assert.match(stderr, testCase.text);
        assert.notEqual(status, 0);
      });
    });
  }

  it('removes its containers when it is ended before a server answers', async () =>
  {
    await assertRemovedWhenEnded(buildCheck({ IS_SERVER_SILENT: 'true' }), commandsBeforeEnd, removed);
  });
};
