import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { withTestRepository, writeTestFiles } from './release/test-repository.mjs';

// A docker whose containers are named by their image, and whose clients answer a ping, and each line they read that is
// no statement. It adds each command to the file DOCKER_LOG, and what the clients read beside a case.
const docker = `#!/usr/bin/env bash
set -eu
command=$1
echo "$command \${*: -1}" >>"$DOCKER_LOG"
case $command in
  run)
    sleep "\${START_SECONDS:-0}"
    while [ "$1" != --cidfile ]; do shift; done
    printf '%s' "\${*: -1}" | tr ':/' '-.' >"$2"
    ;;
  inspect) printf '%s\\n' "\${*: -1}" | sed 's/^\\([^-.]*\\)\\./\\1\\//; s/-/:/' ;;
  exec)
    [ -z "\${IS_SERVER_SILENT:-}" ] || exit 1
    if [ "\${*: -1}" = ping ]; then
      echo "ping $2 $3" >>"$DOCKER_LOG"
      echo PONG
      exit 0
    fi
    input=$(cat)
    case $input in
      *"create database"*) printf '%s\\n' "$input" >>"$DOCKER_LOG" ;;
    esac
    printf '%s\\n' "$input" | grep -v ';$' || true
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
export const withServerCheck = (check, testRun) => withTestRepository(async (repositoryFolder) =>
{
  const logPath = join(repositoryFolder, 'docker.log');

  await writeTestFiles(repositoryFolder, {
    '.github/workflows/ci.yml': workflow,
    'bin/docker': docker,
    ...check.files,
  });

  // The variables of this process stay out, since CI sets some that the check reads.
  const run = spawn(join(repositoryFolder, 'scripts', check.script), {
    env: {
      PATH: `${join(repositoryFolder, 'bin')}:${process.env.PATH}`,
      HOME: repositoryFolder,
      DOCKER_LOG: logPath,
      ...check.environment,
    },
  });
  const output = { stdout: '', stderr: '' };

  run.stdout.on('data', (text) => (output.stdout += text));
  run.stderr.on('data', (text) => (output.stderr += text));

  const closed = once(run, 'close');

  return testRun({
    endRun: () => run.kill('SIGTERM'),
    waitForExit: async () =>
    {
      const [status] = await closed;

      return { ...output, hasPassed: status === 0 };
    },
    // The commands of docker that start with one of the names, in their order.
    readCommands: (...names) =>
    {
      const lines = existsSync(logPath) ? readFileSync(logPath, 'utf8').split('\n') : [];

      return lines.filter((line) => names.some((name) => line.startsWith(`${name} `)));
    },
  });
});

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

    const { hasPassed } = await waitForExit();

    assert.ok(!hasPassed);
    assert.deepEqual(readCommands('rm').sort(), removed);
  });
};
