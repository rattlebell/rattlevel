import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { runGit, withTestRepository, withTestScript } from './release/test-repository.mjs';

const readRepositoryFile = (path) => readFileSync(join(import.meta.dirname, '..', path), 'utf8');

// The machine that SYSTEM and MACHINE name.
const uname = `#!/usr/bin/env bash
case "$1" in
  -s) echo "$SYSTEM" ;;
  -m) echo "$MACHINE" ;;
esac
`;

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

const buildBellFiles = (folder) => ({
  [`${folder}/.bin/bell`]: bell,
  [`${folder}/rattlebell/package.json`]: '{ "version": "0.8.0" }\n',
  [`${folder}/rattlebell/dist/bell.mjs`]: '  COMPILER_CONTAINER_IMAGE = "runner:1";\n',
});

const cloneFiles = {
  'bin/uname': uname,
  'bin/docker': docker,
  'bin/pnpm': pnpm,
  'package.json': '{ "devDependencies": { "rattlebell": "0.8.0" } }\n',
  'examples/tour/dev.sh': readRepositoryFile('examples/tour/dev.sh'),
  'examples/tour/rattlebell.json': '{ "name": "tour" }\n',
  'examples/tour/program': program,
  ...buildBellFiles('to-install'),
};

const builtFiles = {
  ...cloneFiles,
  ...buildBellFiles('node_modules'),
  'examples/tour/.rattlebell/build/tour': program,
};

// A program whose folder has a blank in its path, and another folder for what it writes.
const blankFiles = {
  ...builtFiles,
  'examples/a tour/rattlebell.json': '{ "name": "tour" }\n',
  'examples/a tour/.rattlebell/build/tour': program,
};

const linux = { SYSTEM: 'Linux', MACHINE: 'x86_64' };
const mac = { SYSTEM: 'Darwin', MACHINE: 'arm64' };

const user = `--user ${process.getuid()}:${process.getgid()}`;
const testServers = '--workdir /program --env TEST_DATABASE_URL --env TEST_REDIS_URL';
const runnerCommand = 'runner:1 /program/.rattlebell/build/tour';
const startCommands = [
  'pnpm install --frozen-lockfile --silent',
  'bell toolchain install',
  'bell install',
  'bell build',
];

const cases = [
  {
    name: 'installs, builds, and serves in a container that this machine alone reaches, on a fresh clone on a Mac',
    files: cloneFiles,
    command: ['examples/tour/dev.sh'],
    environment: mac,
    commands: [
      ...startCommands,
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
    commands: [
      'docker run --rm --platform linux/amd64 --network none --volume ROOT/examples/tour:/program ' +
        `${testServers} ${user} ${runnerCommand} queue:work --until-empty`,
    ],
  },
  {
    name: 'installs, builds, and serves without a container on x86-64 Linux',
    files: cloneFiles,
    command: ['examples/tour/dev.sh'],
    environment: linux,
    commands: [...startCommands, 'program serve in tour'],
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

describe('dev.sh of the tour', () =>
{
  for (const { name, files, command, environment, commands } of cases)
  {
    it(name, () => assertCommands(files, command, environment, commands));
  }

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
      const paths = folders.flatMap((folder) => names.map((name) => `${folder}/${name}`));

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
