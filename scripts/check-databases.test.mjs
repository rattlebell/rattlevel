import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildInstalledBell, linux, mac, uname } from './release/test-repository.mjs';
import { assertRemovedWhenEnded, testServers, withServerCheck } from './test-servers.mjs';

// A sqlite3 that reads the .sqliterc of whoever runs it, unless it is told another file.
const sqlite = `#!/usr/bin/env bash
[ "$1" != -version ] || { echo "3.45.1 2024-01-30"; exit 0; }
[ "$1" = -init ] || cat "$HOME/.sqliterc"
grep -v ';$'
`;

// A test program that writes one case for sqlite3, with the due row DUE_ROW, and logs on which server its drivers, its
// migrators, and its workers run, and whether it was built before. A driver waits for a silent server, for no longer
// than the test needs to end the check. The migrator and the worker that die end with DYING_STATUS, and the task that
// FAILING_TASK names fails. The example logs its database, once it was built without one.
const runProgram = `#!/usr/bin/env bash
set -eu
case "$1 $2" in
  "tests database-scripts")
    echo "create table notes (note text);" >"$3/tables.sql"
    printf '%s\\n' "select 1;" "== a case" "1" >"$3/cases.sql"
    printf '%s\\n' "== a case" "\${DUE_ROW:-1}" >"$3/rows.txt"
    ;;
  "tests postgres-driver" | "tests mysql-driver")
    echo "driver $2 at $3 of $SERVER_CONTAINER, built: $IS_BUILT" >>"$COMMAND_LOG"
    [ -z "\${IS_SERVER_SILENT:-}" ] || sleep 2
    echo "what the driver says" >&2
    [ "$2" != "\${FAILING_TASK:-}" ] || exit 132
    ;;
  "tests postgres-"* | "tests mysql-"*)
    echo "\${2#*-} $2 $4 at $3 of $SERVER_CONTAINER, built: $IS_BUILT" >>"$COMMAND_LOG"
    [ "$4" != dying ] || exit "\${DYING_STATUS:-3}"
    [ "$2" != "\${FAILING_TASK:-}" ] || exit 132
    ;;
  "examples/toolshed test")
    [ -n "\${TEST_DATABASE_URL:-}" ] || { touch "$0.toolshed-is-built"; exit 0; }
    [ -e "$0.toolshed-is-built" ]
    url="\${TEST_DATABASE_URL%%:*} \${TEST_DATABASE_URL#*@}"
    echo "example $url of $SERVER_CONTAINER, built: $IS_BUILT" >>"$COMMAND_LOG"
    [ "$SERVER_CONTAINER" != "\${FAILING_EXAMPLE:-}" ] || exit 1
    ;;
  ".new-projects/postgres migrate" | ".new-projects/mysql migrate")
    url="\${SERVER_DATABASE_URL%%:*} \${SERVER_DATABASE_URL#*@}"
    echo "project \${1#*/} $url of $SERVER_CONTAINER, built: $IS_BUILT" >>"$COMMAND_LOG"
    [ "$SERVER_CONTAINER" != "\${FAILING_PROJECT:-}" ] || exit 1
    ;;
  *) exit 1 ;;
esac
`;

const bell = `#!/usr/bin/env bash
echo "bell $* in \${PWD##*/}" >>"$COMMAND_LOG"
`;

const makeDatabaseProjects = `
import { appendFileSync } from 'node:fs';
import { relative } from 'node:path';

const paths = process.argv.slice(2).map((path) => relative(process.cwd(), path));

appendFileSync(process.env.COMMAND_LOG, \`new-projects \${paths.join(' ')}\\n\`);
`;

// What the pairs of processes on one database do.
const pairRoles = ['migrator', 'worker'];

// The check with this sqlite3, these cases, and the variables.
const buildCheck = (environment) => ({
  script: 'check-databases.sh',
  files: {
    '.sqliterc': 'a header\n',
    'bin/sqlite3': sqlite,
    'bin/uname': uname,
    'examples/tour/rattlebell.json': '{ "name": "tour" }\n',
    'scripts/make-database-projects.mjs': makeDatabaseProjects,
    'scripts/run-program.sh': runProgram,
    ...buildInstalledBell(bell),
  },
  environment: { ...linux, ...environment },
});

describe('check-databases.sh', () =>
{
  it('starts the images of its job alone, runs the drivers and the cases, and removes the containers', async () =>
  {
    await withServerCheck(buildCheck({}), async ({ waitForExit, readCommands }) =>
    {
      const { status, stdout, stderr } = await waitForExit();

      assert.deepEqual({ status, stderr }, { status: 0, stderr: '' });
      assert.match(stdout, /^sqlite 3\.45\.1: 1 cases passed$/mu);
      assert.match(stdout, /^postgis\/postgis:18-3\.6: what the driver says$/mu);
      assert.match(stdout, /^mysql:9: what the driver says$/mu);
      assert.deepEqual(readCommands('driver').sort(), [
        'driver mysql-driver at 172.17.0.2 of mysql-9, built: true',
        'driver postgres-driver at 172.17.0.2 of postgis.postgis-18-3.6, built: true',
      ]);

      for (const [driver, container] of [['postgres', 'postgis.postgis-18-3.6'], ['mysql', 'mysql-9']])
      {
        for (const role of pairRoles)
        {
          // Two of a pair start at once, in either order, and the servers beside each other.
          const processes = readCommands(role).filter((line) => line.includes(` of ${container},`));
          const process = (part) => `${role} ${driver}-${role} ${part} at 172.17.0.2 of ${container}, built: true`;

          assert.deepEqual(processes.slice(0, 2), [process('twin'), process('twin')]);
          assert.deepEqual(processes.slice(2).sort(), [process('dying'), process('heir')]);
        }
      }

      assert.deepEqual(readCommands('statement').sort(), [
        'statement mysql-9 mysql create database club',
        'statement mysql-9 mysql create database toolshed',
        'statement postgis.postgis-18-3.6 psql create database club',
        'statement postgis.postgis-18-3.6 psql create database toolshed',
      ]);
      assert.deepEqual(readCommands('example').sort(), [
        'example mysql 127.0.0.1/toolshed of mysql-9, built: true',
        'example postgresql 172.17.0.2/toolshed?sslmode=disable of postgis.postgis-18-3.6, built: true',
      ]);
      assert.deepEqual(readCommands('bell', 'new-projects'), [
        'bell install in tour',
        'bell run rattlevel help in tour',
        'new-projects node_modules/.bin/bell ' +
          'examples/tour/.rattlebell/build/dependency-programs/rattlebell__rattlevel/rattlevel',
      ]);
      assert.deepEqual(readCommands('project').sort(), [
        'project mysql mysql 127.0.0.1/club of mysql-9, built: true',
        'project postgres postgresql 172.17.0.2/club?sslmode=disable of postgis.postgis-18-3.6, built: true',
      ]);
      assert.deepEqual(readCommands('run'),['run postgis/postgis:18-3.6', 'run mysql:9']);
      assert.deepEqual(readCommands('rm').sort(), ['rm mysql-9', 'rm postgis.postgis-18-3.6']);
    });
  });

  it('leaves out the new projects where the machine runs no program of bell', async () =>
  {
    await withServerCheck(buildCheck(mac), async ({ waitForExit, readCommands }) =>
    {
      const { status, stdout, stderr } = await waitForExit();

      assert.deepEqual({ status, stderr }, { status: 0, stderr: '' });
      assert.match(stdout, /^check-databases\.sh: left out the new projects/mu);
      assert.deepEqual(readCommands('bell', 'new-projects', 'project'), []);
      assert.equal(readCommands('example').length, 2);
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
    passedOutput: /^mariadb:11\.8: what the driver says$/mu,
    refusedCases: [
      {
        name: 'where sqlite3 answers another row than the due one',
        environment: { CONTAINERS: 'mariadb-11.8', DUE_ROW: '2' },
        text: /^-2\n\+1\n[^]*a database did not pass/mu,
      },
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
      {
        name: 'where the example does not pass',
        environment: { CONTAINERS: 'mariadb-11.8', FAILING_EXAMPLE: 'mariadb-11.8' },
        text: /a database did not pass/u,
      },
      {
        name: 'where a new project does not migrate',
        environment: { CONTAINERS: 'mariadb-11.8', FAILING_PROJECT: 'mariadb-11.8' },
        text: /a database did not pass/u,
      },
    ],
    commandsBeforeEnd: ['inspect postgis.postgis-18-3.6', 'inspect mysql-9'],
    removed: ['rm mysql-9', 'rm postgis.postgis-18-3.6'],
  });
});
