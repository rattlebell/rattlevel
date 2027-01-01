import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { withTestScript } from './release/test-repository.mjs';

const devScript = readFileSync(join(import.meta.dirname, '../examples/toolshed/dev.sh'), 'utf8');

// A docker with the containers of both databases, of which the one that RUNNING_CONTAINER names runs, and whose servers
// answer.
const docker = `#!/usr/bin/env bash
set -eu
case "$1 $2" in
  "container inspect") [ "$3" != --format ] || { [ "$5" = "$RUNNING_CONTAINER" ] && echo true || echo false; } ;;
  start* | stop*) echo "$*" >>"$COMMAND_LOG" ;;
esac
`;

// In place of the program, which it names with its arguments. As the server it ends once Vite runs, and fails where none
// does: before that the shell of Vite still has the exit trap of dev.sh, and would run it too.
const runProgram = `#!/usr/bin/env bash
echo "program $*" >>"$COMMAND_LOG"
[ "$#" -eq 1 ] || exit 0
for _ in {1..300}; do
  ! grep -q "^vite" "$COMMAND_LOG" || exit 0
  sleep 0.01
done
echo "Vite does not run" >&2
exit 1
`;

// Runs until somebody ends it.
const vite = `#!/usr/bin/env bash
echo "vite runs" >>"$COMMAND_LOG"
exec sleep 60
`;

const nothing = '#!/usr/bin/env bash\n';

// The checkout after a first start, but for its settings and Vite.
const files = {
  'bin/docker': docker,
  'bin/pnpm': nothing,
  'scripts/run-program.sh': runProgram,
  'examples/toolshed/dev.sh': devScript,
  'examples/toolshed/.rattlebell/build/toolshed': nothing,
};

const POSTGRES_CONTAINER = 'toolshed-dev-postgres';
const MYSQL_CONTAINER = 'toolshed-dev-mysql';

const commandRun = 'program examples/toolshed workflow:list';
const serverRuns = ['migrate', 'seed', ''].map((task) => `program examples/toolshed ${task}`.trimEnd());

const cases = [
  {
    name: 'leaves the container running that a command started, and stops none where none runs',
    scriptArguments: ['workflow:list'],
    database: 'postgres',
    runningContainer: '',
    commands: [`start ${POSTGRES_CONTAINER}`, commandRun],
  },
  {
    name: 'stops the container that the server started',
    scriptArguments: [],
    database: 'postgres',
    runningContainer: '',
    commands: [`start ${POSTGRES_CONTAINER}`, ...serverRuns, `stop ${POSTGRES_CONTAINER}`],
  },
  {
    name: 'leaves the container running that ran before the server',
    scriptArguments: [],
    database: 'postgres',
    runningContainer: POSTGRES_CONTAINER,
    commands: serverRuns,
  },
  {
    name: 'fails with the server',
    scriptArguments: [],
    database: 'postgres',
    runningContainer: POSTGRES_CONTAINER,
    viteProgram: nothing,
    commands: serverRuns,
    exit: { status: 1, stderr: 'Vite does not run\n' },
  },
  {
    name: 'stops the container of PostgreSQL before that of MySQL starts',
    scriptArguments: ['workflow:list'],
    database: 'mysql',
    runningContainer: POSTGRES_CONTAINER,
    commands: [`stop ${POSTGRES_CONTAINER}`, `start ${MYSQL_CONTAINER}`, commandRun],
  },
  {
    name: 'stops the container of MySQL before that of PostgreSQL starts',
    scriptArguments: ['workflow:list'],
    database: 'postgres',
    runningContainer: MYSQL_CONTAINER,
    commands: [`stop ${MYSQL_CONTAINER}`, `start ${POSTGRES_CONTAINER}`, commandRun],
  },
];

const success = { status: 0, stderr: '' };

describe('dev.sh of toolshed', () =>
{
  for (const testCase of cases)
  {
    it(testCase.name, async () =>
    {
      const caseFiles = {
        ...files,
        'examples/toolshed/.env': `DATABASE_URL=${testCase.database}://localhost/toolshed\n`,
        'examples/toolshed/frontend/node_modules/.bin/vite': testCase.viteProgram ?? vite,
      };

      await withTestScript(
        caseFiles,
        ['examples/toolshed/dev.sh', ...testCase.scriptArguments],
        { RUNNING_CONTAINER: testCase.runningContainer },
        async ({ waitForExit, readCommands }) =>
        {
          const { status, stderr } = await waitForExit();

          assert.deepEqual({ status, stderr }, testCase.exit ?? success);
          assert.deepEqual(readCommands('start', 'program', 'stop'), testCase.commands);
        },
      );
    });
  }
});
