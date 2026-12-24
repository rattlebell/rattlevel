import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import { startTestScript, withTestRepository, writeTestFiles } from './release/test-repository.mjs';

// A docker whose containers are named by their image, and whose clients answer each line that is no statement. It logs
// what the clients read beside a case too.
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
  inspect) printf '%s\\n' "\${*: -1}" | sed 's/^postgis\\./postgis\\//; s/-/:/' ;;
  exec)
    [ -z "\${IS_SERVER_SILENT:-}" ] || exit 1
    input=$(cat)
    case $input in
      *"create database"*) printf '%s\\n' "$input" >>"$COMMAND_LOG" ;;
    esac
    printf '%s\\n' "$input" | grep -v ';$' || true
    ;;
esac
`;

// A sqlite3 that reads the .sqliterc of whoever runs it, unless it is told another file.
const sqlite = `#!/usr/bin/env bash
[ "$1" != -version ] || { echo "3.45.1 2024-01-30"; exit 0; }
[ "$1" = -init ] || cat "$HOME/.sqliterc"
grep -v ';$'
`;

const runProgram = `#!/usr/bin/env bash
set -eu
[ "$1 $2" = "tests database-scripts" ]
for dialect in postgres mysql mariadb sqlite; do
  mkdir "$3/$dialect"
  echo "create table notes (note text);" >"$3/$dialect/tables.sql"
  printf '%s\\n' "select 1;" "== a case" "1" >"$3/$dialect/cases.sql"
  printf '%s\\n' "== a case" "1" >"$3/$dialect/rows.txt"
done
`;

const workflow = `
      postgres_newest:
        image: postgis/postgis:18-3.6
      mysql_newest:
        image: mysql:9
`;

// Starts the check in a repository of its own, with this docker, this sqlite3, and these cases, and hands it to the
// test.
const withDatabases = (environment, testRun) => withTestRepository(async (repositoryFolder) =>
{
  await writeTestFiles(repositoryFolder, {
    '.github/workflows/ci.yml': workflow,
    '.sqliterc': 'a header\n',
    'bin/docker': docker,
    'bin/sqlite3': sqlite,
    'scripts/run-program.sh': runProgram,
  });

  return testRun(startTestScript(repositoryFolder, ['scripts/check-databases.sh'], environment));
});

describe('check-databases.sh', () =>
{
  it('starts the images of ci.yml, runs the cases in each mode, and removes the containers', async () =>
  {
    await withDatabases({}, async ({ waitForExit, readCommands }) =>
    {
      const { status, stdout, stderr } = await waitForExit();
      const passed = stdout.split('\n').filter((line) => line.endsWith(': 1 cases passed'));
      const countPassed = (label) => passed.filter((line) => line.startsWith(label)).length;

      assert.deepEqual({ status, stderr }, { status: 0, stderr: '' });
      assert.equal(countPassed('sqlite 3.45.1'), 1);
      assert.equal(countPassed('postgis/postgis:18-3.6 after set '), 2);
      assert.equal(countPassed('mysql:9 after set '), 3);
      assert.deepEqual(readCommands('run'), ['run postgis/postgis:18-3.6', 'run mysql:9']);
      assert.deepEqual(readCommands('rm').sort(), ['rm mysql-9', 'rm postgis.postgis-18-3.6']);
      // A sed of BSD would have written the line break between two statements as a letter.
      assert.deepEqual(readCommands('create'), Array(2).fill('create database rattlevel_query;'));
    });
  });

  it('takes the containers it is given, and leaves them', async () =>
  {
    await withDatabases({ CI: 'true', CONTAINERS: 'mariadb-11.8' }, async ({ waitForExit, readCommands }) =>
    {
      const { status, stdout, stderr } = await waitForExit();

      assert.deepEqual({ status, stderr }, { status: 0, stderr: '' });
      assert.match(stdout, /^mariadb:11\.8 after set /mu);
      assert.deepEqual(readCommands('run', 'rm'), []);
    });
  });

  const refusedCases = [
    { name: 'in CI without a container', environment: { CI: 'true', CONTAINERS: '' }, text: /CONTAINERS is empty/u },
    {
      name: 'on a container of another database',
      environment: { CONTAINERS: 'redis-8' },
      text: /redis:8: no database of rattlevel_query/u,
    },
  ];

  for (const testCase of refusedCases)
  {
    it(`fails ${testCase.name}`, async () =>
    {
      await withDatabases(testCase.environment, async ({ waitForExit }) =>
      {
        const { status, stderr } = await waitForExit();

        assert.match(stderr, testCase.text);
        assert.notEqual(status, 0);
      });
    });
  }

  // Each case ends the script once docker ran these commands, and names the containers that have to go.
  const endedCases = [
    {
      name: 'while a container starts',
      environment: { START_SECONDS: '0.5' },
      commands: ['run postgis/postgis:18-3.6'],
      removed: ['rm postgis.postgis-18-3.6'],
    },
    {
      name: 'before the servers answer',
      environment: { IS_SERVER_SILENT: 'true' },
      commands: ['inspect postgis.postgis-18-3.6', 'inspect mysql-9'],
      removed: ['rm postgis.postgis-18-3.6', 'rm mysql-9'],
    },
  ];

  for (const testCase of endedCases)
  {
    it(`removes its containers when it is ended ${testCase.name}`, async () =>
    {
      await withDatabases(testCase.environment, async ({ endRun, waitForExit, readCommands }) =>
      {
        while (!testCase.commands.every((command) => readCommands('run', 'inspect').includes(command)))
        {
          await sleep(20);
        }

        endRun();

        const { status } = await waitForExit();
        const removed = readCommands('rm');

        assert.notEqual(status, 0);
        assert.ok(testCase.removed.every((command) => removed.includes(command)), removed.join(', '));
      });
    });
  }
});
