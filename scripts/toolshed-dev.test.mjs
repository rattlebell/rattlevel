import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { withTestScript } from './release/test-repository.mjs';

const devScript = readFileSync(join(import.meta.dirname, '../examples/toolshed/dev.sh'), 'utf8');

// A docker with the container of the database, which runs where IS_RUNNING says true, and whose server answers.
const docker = `#!/usr/bin/env bash
set -eu
case "$1 $2" in
  "container inspect") [ "$3" != --format ] || echo "$IS_RUNNING" ;;
  start* | stop*) echo "$*" >>"$COMMAND_LOG" ;;
esac
`;

// In place of the program, which it names with its arguments.
const runProgram = `#!/usr/bin/env bash
echo "program $*" >>"$COMMAND_LOG"
`;

const nothing = '#!/usr/bin/env bash\n';

// The checkout after a first start, whose server of Vite runs until somebody ends it.
const files = {
  'bin/docker': docker,
  'bin/pnpm': nothing,
  'scripts/run-program.sh': runProgram,
  'examples/toolshed/dev.sh': devScript,
  'examples/toolshed/.env': 'DATABASE_URL=postgres://localhost/toolshed\n',
  'examples/toolshed/.rattlebell/build/toolshed': nothing,
  'examples/toolshed/frontend/node_modules/.bin/vite': '#!/usr/bin/env bash\nexec sleep 60\n',
};

const start = 'start toolshed-dev-postgres';
const stop = 'stop toolshed-dev-postgres';
const serverRuns = ['migrate', 'seed', ''].map((task) => `program examples/toolshed ${task}`.trimEnd());

const cases = [
  {
    name: 'leaves the container running that a command started',
    scriptArguments: ['workflow:list'],
    isRunning: false,
    commands: [start, 'program examples/toolshed workflow:list'],
  },
  {
    name: 'stops the container that the server started',
    scriptArguments: [],
    isRunning: false,
    commands: [start, ...serverRuns, stop],
  },
  {
    name: 'leaves the container running that ran before the server',
    scriptArguments: [],
    isRunning: true,
    commands: serverRuns,
  },
];

describe('dev.sh of toolshed', () =>
{
  for (const { name, scriptArguments, isRunning, commands } of cases)
  {
    it(name, async () =>
    {
      await withTestScript(
        files,
        ['examples/toolshed/dev.sh', ...scriptArguments],
        { IS_RUNNING: String(isRunning) },
        async ({ waitForExit, readCommands }) =>
        {
          const { status, stderr } = await waitForExit();

          assert.deepEqual({ status, stderr }, { status: 0, stderr: '' });
          assert.deepEqual(readCommands('start', 'program', 'stop'), commands);
        },
      );
    });
  }
});
