import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { buildInstalledBell, linux, mac, uname, withTestScript } from './release/test-repository.mjs';

const readRepositoryFile = (path) => readFileSync(join(import.meta.dirname, '..', path), 'utf8');

// A docker that logs each argument as a shell quotes it, with the folder of the repository as ROOT.
const docker = `#!/usr/bin/env bash
root=$(cd -P "$(dirname "$0")/.." && pwd -P)
{
  printf docker
  printf ' %q' "\${@//"$root"/ROOT}"
  echo
} >>"$COMMAND_LOG"
`;

// Installs the bell of the checkout, which has none before.
const pnpm = `#!/usr/bin/env bash
echo "pnpm $*" >>"$COMMAND_LOG"
mv to-install node_modules
`;

const program = `#!/usr/bin/env bash
echo "program $* in \${PWD##*/examples/}" >>"$COMMAND_LOG"
`;

// Its build puts the program where the one of bell does.
const bell = `#!/usr/bin/env bash
set -eu
echo "bell $*" >>"$COMMAND_LOG"
[ "$1" != build ] || { mkdir -p .rattlebell/build && cp program .rattlebell/build/tour; }
`;

const settingsExample = 'APP_ENV=local\nAPP_KEY=\nDATABASE_URL=sqlite:tour.db\n';

const cloneFiles = {
  'bin/uname': uname,
  'bin/docker': docker,
  'bin/pnpm': pnpm,
  'examples/tour/dev.sh': readRepositoryFile('examples/tour/dev.sh'),
  'examples/tour/rattlebell.json': '{ "name": "tour" }\n',
  'examples/tour/program': program,
  'examples/tour/.env.example': settingsExample,
  ...buildInstalledBell(bell, 'to-install'),
};

const builtFiles = {
  ...cloneFiles,
  ...buildInstalledBell(bell),
  'examples/tour/.rattlebell/build/tour': program,
};

// A program whose folder has a blank in its path, and another folder for what it writes.
const blankFiles = {
  ...builtFiles,
  'examples/a tour/rattlebell.json': '{ "name": "tour" }\n',
  'examples/a tour/.rattlebell/build/tour': program,
};

const user = `--user ${process.getuid()}:${process.getgid()}`;
const testServers = '--workdir /program --env TEST_DATABASE_URL --env TEST_REDIS_URL';
const runnerImage = readRepositoryFile('scripts/run-program.sh').match(/^ +runner_image=(\S+)$/m)[1];
const runnerCommand = `${runnerImage} /program/.rattlebell/build/tour`;
const startCommands = [
  'pnpm install --frozen-lockfile --silent',
  'bell install',
  'bell build',
];

// A command in a container, which reaches no network and writes into the folder of the tour.
const lonePrefix = 'docker run --rm --platform linux/amd64 --network none --volume ROOT/examples/tour:/program ' +
  `${testServers} ${user} ${runnerCommand}`;

const cases = [
  {
    name: 'migrates and then serves in a container that this machine alone reaches, on a fresh clone on a Mac',
    files: cloneFiles,
    command: ['examples/tour/dev.sh'],
    // One of the caller does not count.
    environment: { ...mac, PUBLISHED_PORT: '9000' },
    commands: [
      ...startCommands,
      `${lonePrefix} migrate`,
      'docker run --rm --platform linux/amd64 --network bridge --publish 127.0.0.1:8000:8000 ' +
        `--env APP_ADDRESS=0.0.0.0:8000 --volume ROOT/examples/tour:/program ${testServers} ${user} ` +
        `${runnerCommand} serve`,
    ],
  },
  {
    name: 'runs a command in a container without a port and without a build on a Mac',
    files: builtFiles,
    command: ['examples/tour/dev.sh', 'queue:work', '--until-empty'],
    // One of the caller does not count.
    environment: { ...mac, PUBLISHED_PORT: '8000' },
    commands: [`${lonePrefix} queue:work --until-empty`],
  },
  {
    name: 'migrates and then serves without a container on x86-64 Linux',
    files: cloneFiles,
    command: ['examples/tour/dev.sh'],
    environment: linux,
    commands: [...startCommands, 'program migrate in tour', 'program serve in tour'],
  },
  {
    name: 'runs a command without a container and without a build on x86-64 Linux',
    files: builtFiles,
    command: ['examples/tour/dev.sh', 'queue:work'],
    environment: linux,
    commands: ['program queue:work in tour'],
  },
];

const runnerCases = [
  {
    name: 'gives a program no network and its folder to read alone',
    environment: {},
    options: `--network none --volume ROOT/examples/a\\ tour:/program:ro ${testServers}`,
  },
  {
    name: 'gives a program another folder to write into',
    environment: { WRITABLE_FOLDER: '/a folder' },
    options: `--network none --volume ROOT/examples/a\\ tour:/program:ro ${testServers} ${user} ` +
      '--volume /a\\ folder:/a\\ folder',
  },
  {
    name: 'publishes no port in the network of a server',
    environment: { SERVER_CONTAINER: 'postgres-18', PUBLISHED_PORT: '8000' },
    options: `--network container:postgres-18 --volume ROOT/examples/a\\ tour:/program:ro ${testServers}`,
  },
  {
    name: 'gives a program its database on a server, and none that the caller has for another program',
    environment: {
      SERVER_CONTAINER: 'postgres-18',
      SERVER_DATABASE_URL: 'postgres://127.0.0.1/club',
      DATABASE_URL: 'postgres://127.0.0.1/another',
    },
    options: `--network container:postgres-18 --volume ROOT/examples/a\\ tour:/program:ro ${testServers} ` +
      '--env DATABASE_URL=postgres://127.0.0.1/club',
  },
];

const assertCommands = (files, command, environment, commands) =>
{
  return withTestScript(files, command, environment, async ({ waitForExit, readCommands }) =>
  {
    const { status, stderr } = await waitForExit();

    assert.deepEqual({ status, stderr }, { status: 0, stderr: '' });
    assert.deepEqual(readCommands('pnpm', 'bell', 'docker', 'program'), commands);
  });
};

// Starts the tour, and shows its settings with who may read them.
const startAndShowSettings = (files) =>
{
  const show = 'cd examples/tour; ls -l .env | cut -c1-10; cat .env';

  return withTestScript(files, ['bash', '-ec', `examples/tour/dev.sh; ${show}`], linux);
};

describe('dev.sh of the tour', () =>
{
  for (const { name, files, command, environment, commands } of cases)
  {
    it(name, () => assertCommands(files, command, environment, commands));
  }

  it('writes the settings with a new key for their owner alone, and shows no key', async () =>
  {
    const { status, stdout, stderr } = await startAndShowSettings(cloneFiles);
    // 32 bytes as base64url.
    const shown = stdout.replace(/^APP_KEY=[\w-]{43}$/mu, 'APP_KEY=<key>');

    assert.deepEqual({ status, shown, stderr }, {
      status: 0,
      shown: `-rw-------\n${settingsExample.replace('APP_KEY=', 'APP_KEY=<key>')}`,
      stderr: '',
    });
  });

  it('leaves the settings that are there as they are', async () =>
  {
    const ownSettings = 'APP_KEY=of-somebody\n';
    const { status, stdout } = await startAndShowSettings({ ...cloneFiles, 'examples/tour/.env': ownSettings });

    assert.equal(status, 0);
    assert.ok(stdout.endsWith(`\n${ownSettings}`), stdout);
  });

  it('writes no settings and serves nothing where node draws no key', async () =>
  {
    const failingFiles = { ...cloneFiles, 'bin/node': '#!/usr/bin/env bash\nexit 7\n' };
    const command = 'examples/tour/dev.sh; echo "status $?"; [ -e examples/tour/.env ] || echo "no settings"';
    const { stdout } = await withTestScript(failingFiles, ['bash', '-c', command], linux);

    assert.equal(stdout, 'status 7\nno settings\n');
  });

  it('refuses a command before the first build, and says what to do', async () =>
  {
    await withTestScript(
      cloneFiles,
      ['examples/tour/dev.sh', 'queue:work'],
      linux,
      async ({ waitForExit, readCommands }) =>
      {
        const { status, stderr } = await waitForExit();

        assert.equal(status, 1);
        assert.equal(stderr, 'dev.sh: the program is not built yet: start dev.sh without an argument first\n');
        assert.deepEqual(readCommands('pnpm', 'bell', 'docker', 'program'), []);
      },
    );
  });

  it('writes nothing that git takes', async () =>
  {
    const names = ['tour.db', 'tour.db-journal', 'tour.db-wal', 'tour.db-migration-lock'];
    const folders = ['examples/tour', 'examples/tour/data'];
    const databasePaths = folders.flatMap((folder) => names.map((name) => `${folder}/${name}`));
    const paths = ['examples/tour/.env', ...databasePaths];
    const ignoreFiles = ['.gitignore', 'examples/tour/.gitignore'];
    const { stdout } = await withTestScript(
      Object.fromEntries(ignoreFiles.map((path) => [path, readRepositoryFile(path)])),
      ['git', 'check-ignore', '--no-index', ...paths],
    );

    assert.deepEqual(stdout.trimEnd().split('\n'), paths);
  });
});

describe('run-program.sh in a container', () =>
{
  for (const { name, environment, options } of runnerCases)
  {
    it(name, () => assertCommands(
      blankFiles,
      ['scripts/run-program.sh', 'examples/a tour', 'test'],
      { ...mac, IS_BUILT: 'true', ...environment },
      [`docker run --rm --platform linux/amd64 ${options} ${runnerCommand} test`],
    ));
  }
});
