import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import {
  buildInstalledBell,
  linux,
  mac,
  runGit,
  uname,
  withTestRepository,
  withTestScript,
} from './release/test-repository.mjs';

const readRepositoryFile = (path) => readFileSync(join(import.meta.dirname, '..', path), 'utf8');

const keyLine = 'APP_KEY=drawn-by-the-test';

// What the program says when it is to make a key, whether it runs by itself or in a container.
const answerMakeKey = `[[ " $* " != *" make-key "* ]] || echo ${keyLine}`;

// A docker that logs each argument as a shell quotes it, with the folder of the repository as ROOT.
const docker = `#!/usr/bin/env bash
root=$(cd -P "$(dirname "$0")/.." && pwd -P)
{
  printf docker
  printf ' %q' "\${@//"$root"/ROOT}"
  echo
} >>"$COMMAND_LOG"
${answerMakeKey}
`;

// Installs the bell of the checkout, which has none before.
const pnpm = `#!/usr/bin/env bash
echo "pnpm $*" >>"$COMMAND_LOG"
mv to-install node_modules
`;

const program = `#!/usr/bin/env bash
echo "program $* in \${PWD##*/examples/}" >>"$COMMAND_LOG"
${answerMakeKey}
`;

// Its build puts the program where the one of bell does, and says so on the standard output, as bell does.
const bell = `#!/usr/bin/env bash
set -eu
echo "bell $*" >>"$COMMAND_LOG"
[ "$1" != build ] || { mkdir -p .rattlebell/build && cp program .rattlebell/build/tour && echo built; }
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

// A clone whose settings somebody wrote.
const ownSettings = 'APP_KEY=of-somebody\n';
const settledFiles = { ...cloneFiles, 'examples/tour/.env': ownSettings };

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
    name: 'makes a key, migrates, and serves in a container that this machine alone reaches, on a fresh clone on a Mac',
    files: cloneFiles,
    command: ['examples/tour/dev.sh'],
    // One of the caller does not count.
    environment: { ...mac, PUBLISHED_PORT: '9000' },
    commands: [
      ...startCommands,
      `${lonePrefix} make-key`,
      `${lonePrefix} migrate`,
      'docker run --rm --platform linux/amd64 --network bridge --publish 127.0.0.1:8000:8000 ' +
        `--env APP_ADDRESS=0.0.0.0:8000 --volume ROOT/examples/tour:/program ${testServers} ${user} ` +
        `${runnerCommand} serve`,
    ],
    // The build speaks beside the key, whose line alone goes into the settings.
    complaint: 'built\n',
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
    name: 'migrates before it serves, without a container on x86-64 Linux, and makes no key where the settings stand',
    files: settledFiles,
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

const assertCommands = (files, command, environment, commands, complaint = '') =>
{
  return withTestScript(files, command, environment, async ({ waitForExit, readCommands }) =>
  {
    const { status, stderr } = await waitForExit();

    assert.deepEqual({ status, stderr }, { status: 0, stderr: complaint });
    assert.deepEqual(readCommands('pnpm', 'bell', 'docker', 'program'), commands);
  });
};

// Starts the tour, and shows its settings after what the start itself shows.
const startAndShowSettings = (files) =>
{
  const show = 'cd examples/tour; ls -l .env | cut -c1-10; cat .env';

  return withTestScript(files, ['bash', '-ec', `examples/tour/dev.sh; ${show}`], linux);
};

describe('dev.sh of the tour', () =>
{
  for (const { name, files, command, environment, commands, complaint } of cases)
  {
    it(name, () => assertCommands(files, command, environment, commands, complaint));
  }

  it('writes the settings with a new key for their owner alone, and shows the build and not the key', async () =>
  {
    assert.deepEqual(await startAndShowSettings(cloneFiles), {
      status: 0,
      stdout: `-rw-------\n${settingsExample.replace('APP_KEY=', keyLine)}`,
      stderr: 'built\n',
    });
  });

  it('leaves the settings that are there as they are', async () =>
  {
    const { status, stdout } = await startAndShowSettings(settledFiles);

    assert.equal(status, 0);
    assert.ok(stdout.endsWith(`\n${ownSettings}`), stdout);
  });

  it('writes no settings and serves nothing where no key is made', async () =>
  {
    const failingFiles = { ...cloneFiles, 'examples/tour/program': '#!/usr/bin/env bash\nexit 7\n' };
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
    await withTestRepository(async (repositoryFolder) =>
    {
      const names = ['tour.db', 'tour.db-journal', 'tour.db-wal', 'tour.db-migration-lock'];
      const folders = ['examples/tour', 'examples/tour/data'];
      const databasePaths = folders.flatMap((folder) => names.map((name) => `${folder}/${name}`));
      const paths = ['examples/tour/.env', ...databasePaths];

      await writeFile(join(repositoryFolder, '.gitignore'), readRepositoryFile('.gitignore'));

      const ignored = runGit(repositoryFolder, ['check-ignore', '--no-index', '--stdin'], paths.join('\n'));

      assert.deepEqual(ignored.trimEnd().split('\n'), paths);
    });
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
