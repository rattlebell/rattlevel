import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { assertRemovedWhenEnded, withServerCheck } from './test-servers.mjs';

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

// The check with this sqlite3, these cases, and the variables.
const buildCheck = (environment) => ({
  script: 'check-databases.sh',
  files: {
    '.sqliterc': 'a header\n',
    'bin/sqlite3': sqlite,
    'scripts/run-program.sh': runProgram,
  },
  environment,
});

describe('check-databases.sh', () =>
{
  it('starts the images of its job alone, runs the cases in each mode, and removes the containers', async () =>
  {
    await withServerCheck(buildCheck({}), async ({ waitForExit, readCommands }) =>
    {
      const { stdout, stderr, hasPassed } = await waitForExit();
      const passed = stdout.split('\n').filter((line) => line.endsWith(': 1 cases passed'));
      const countPassed = (label) => passed.filter((line) => line.startsWith(label)).length;

      assert.deepEqual({ stderr, hasPassed }, { stderr: '', hasPassed: true });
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
    const check = buildCheck({ CI: 'true', CONTAINERS: 'mariadb-11.8' });

    await withServerCheck(check, async ({ waitForExit, readCommands }) =>
    {
      const { stdout, stderr, hasPassed } = await waitForExit();

      assert.deepEqual({ stderr, hasPassed }, { stderr: '', hasPassed: true });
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
      await withServerCheck(buildCheck(testCase.environment), async ({ waitForExit }) =>
      {
        const { stderr, hasPassed } = await waitForExit();

        assert.match(stderr, testCase.text);
        assert.ok(!hasPassed);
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
      removed: ['rm mysql-9', 'rm postgis.postgis-18-3.6'],
    },
  ];

  for (const testCase of endedCases)
  {
    it(`removes its containers when it is ended ${testCase.name}`, async () =>
    {
      await assertRemovedWhenEnded(buildCheck(testCase.environment), testCase.commands, testCase.removed);
    });
  }
});
