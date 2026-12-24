import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { assertRemovedWhenEnded, testServers, withServerCheck } from './test-servers.mjs';

// A sqlite3 that reads the .sqliterc of whoever runs it, unless it is told another file.
const sqlite = `#!/usr/bin/env bash
[ "$1" != -version ] || { echo "3.45.1 2024-01-30"; exit 0; }
[ "$1" = -init ] || cat "$HOME/.sqliterc"
grep -v ';$'
`;

// A test program that writes its one case for each client, and logs on which server its driver, its migrators, and its
// workers run, and whether it was built before. The migrator and the worker that die end with DYING_STATUS, and the task
// that FAILING_TASK names fails.
const runProgram = `#!/usr/bin/env bash
set -eu
case "$1 $2" in
  "tests database-scripts")
    for dialect in mysql mariadb sqlite; do
      mkdir "$3/$dialect"
      echo "create table notes (note text);" >"$3/$dialect/tables.sql"
      printf '%s\\n' "select 1;" "== a case" "1" >"$3/$dialect/cases.sql"
      printf '%s\\n' "== a case" "1" >"$3/$dialect/rows.txt"
    done
    ;;
  "tests postgres-driver")
    echo "driver $3 of $SERVER_CONTAINER, built: $IS_BUILT" >>"$COMMAND_LOG"
    echo "what the driver says" >&2
    [ "$2" != "\${FAILING_TASK:-}" ] || exit 132
    ;;
  "tests postgres-"*)
    echo "\${2#postgres-} $4 at $3 of $SERVER_CONTAINER, built: $IS_BUILT" >>"$COMMAND_LOG"
    [ "$4" != dying ] || exit "\${DYING_STATUS:-3}"
    [ "$2" != "\${FAILING_TASK:-}" ] || exit 132
    ;;
  *) exit 1 ;;
esac
`;

// What the pairs of processes on one database do.
const pairRoles = ['migrator', 'worker'];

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
  it('starts the images of its job alone, runs the driver and the cases, and removes the containers', async () =>
  {
    await withServerCheck(buildCheck({}), async ({ waitForExit, readCommands }) =>
    {
      const { status, stdout, stderr } = await waitForExit();
      const passed = stdout.split('\n').filter((line) => line.endsWith(': 1 cases passed'));
      const countPassed = (label) => passed.filter((line) => line.startsWith(label)).length;

      assert.deepEqual({ status, stderr }, { status: 0, stderr: '' });
      assert.equal(countPassed('sqlite 3.45.1'), 1);
      assert.equal(countPassed('mysql:9 after set '), 3);
      assert.match(stdout, /^postgis\/postgis:18-3\.6: what the driver says$/mu);
      assert.deepEqual(readCommands('driver'), ['driver 172.17.0.2 of postgis.postgis-18-3.6, built: true']);

      // Two of a pair start at once, in either order.
      for (const role of pairRoles)
      {
        const processes = readCommands(role);
        const process = (part) => `${role} ${part} at 172.17.0.2 of postgis.postgis-18-3.6, built: true`;

        assert.deepEqual(processes.slice(0, 2), [process('twin'), process('twin')]);
        assert.deepEqual(processes.slice(2).sort(), [process('dying'), process('heir')]);
      }
      assert.deepEqual(readCommands('run'), ['run postgis/postgis:18-3.6', 'run mysql:9']);
      assert.deepEqual(readCommands('rm').sort(), ['rm mysql-9', 'rm postgis.postgis-18-3.6']);
      // A sed of BSD would have written the line break between two statements as a letter.
      assert.deepEqual(readCommands('create'), ['create database rattlevel_query;']);
    });
  });

  it('removes its containers when it is ended while a container starts', async () =>
  {
    await assertRemovedWhenEnded(
      buildCheck({ START_SECONDS: '0.5' }),
      ['run postgis/postgis:18-3.6'],
      ['rm postgis.postgis-18-3.6'],
    );
  });

  testServers(buildCheck, {
    givenContainers: 'mariadb-11.8',
    passedOutput: /^mariadb:11\.8 after set /mu,
    refusedCases: [
      {
        name: 'on a container of another database',
        environment: { CONTAINERS: 'redis-8' },
        text: /redis:8: no database of rattlevel_query/u,
      },
      {
        name: 'where the driver does not pass',
        environment: { CONTAINERS: 'postgis.postgis-15-3.5', FAILING_TASK: 'postgres-driver' },
        text: /a database did not pass/u,
      },
      ...pairRoles.map((role) => ({
        name: `where a ${role} beside another one does not pass`,
        environment: { CONTAINERS: 'postgis.postgis-15-3.5', FAILING_TASK: `postgres-${role}` },
        text: new RegExp(
          String.raw`postgis:15-3\.5: postgres-${role} twin and twin ended with 132 and 132, not with 0 and 0`,
          'u',
        ),
      })),
      {
        name: 'where the process that has to die in a migration ends well',
        environment: { CONTAINERS: 'postgis.postgis-15-3.5', DYING_STATUS: '0' },
        text: /postgis:15-3\.5: postgres-migrator dying and heir ended with 0 and 0, not with 3 and 0/u,
      },
    ],
    commandsBeforeEnd: ['inspect postgis.postgis-18-3.6', 'inspect mysql-9'],
    removed: ['rm mysql-9', 'rm postgis.postgis-18-3.6'],
  });
});
