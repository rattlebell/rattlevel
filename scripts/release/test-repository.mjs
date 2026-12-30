import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { devNull, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

// A test sets the identity of no person and takes no configuration of the machine.
const gitSettings = {
  GIT_CONFIG_GLOBAL: devNull,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
};

// Git takes its repository from a variable such as GIT_DIR before the folder it runs in, so a test passes on none
// of the git variables of its own process.
const gitEnvironment = {
  ...Object.fromEntries(Object.entries(process.env).filter((entry) => !entry[0].startsWith('GIT_'))),
  ...gitSettings,
};

export const runGit = (repositoryFolder, gitArguments, input = '') =>
{
  return execFileSync('git', gitArguments, {
    cwd: repositoryFolder,
    encoding: 'utf8',
    env: gitEnvironment,
    input: input,
    stdio: 'pipe',
  });
};

// Merges a pull request of an empty commit into the branch main, which is checked out and holds a commit, and moves
// origin/main there.
export const mergeTestPullRequest = (repositoryFolder, pullRequest) =>
{
  const branch = `feat/pull-request-${pullRequest.number}`;

  runGit(repositoryFolder, ['checkout', '--quiet', '-b', branch]);
  runGit(repositoryFolder, ['commit', '--quiet', '--allow-empty', '--message', 'chore(repo): change nothing']);
  runGit(repositoryFolder, ['checkout', '--quiet', 'main']);
  runGit(repositoryFolder, [
    'merge',
    '--quiet',
    '--no-ff',
    '--message',
    `Merge pull request #${pullRequest.number} from rattlebell/${branch}`,
    '--message',
    pullRequest.title,
    branch,
  ]);
  runGit(repositoryFolder, ['update-ref', 'refs/remotes/origin/main', 'main']);
};

// Copies the scripts into the repository, and writes each file by its path, in place of a script that has it. A test
// can run each one, since some stand in for a program.
const writeTestFiles = async (repositoryFolder, files) =>
{
  await cp(join(import.meta.dirname, '..'), join(repositoryFolder, 'scripts'), { recursive: true });

  for (const [path, text] of Object.entries(files))
  {
    const filePath = join(repositoryFolder, path);

    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, text, { mode: 0o755 });
  }
};

// Starts a script, or another program, in the folder of the repository, whose bin/ stands before the PATH and which is
// the home too, whatever the environment of the caller holds. A program in bin/ adds what it is asked to do to the file
// COMMAND_LOG, a line each. The script has a process group of its own, so a program that a test puts in the place of
// another one can send that group Ctrl-C.
const startTestScript = (repositoryFolder, [program, ...programArguments], environment = {}) =>
{
  const logPath = join(repositoryFolder, 'command.log');
  const run = spawn(program, programArguments, {
    cwd: repositoryFolder,
    detached: true,
    env: {
      ...gitSettings,
      ...environment,
      PATH: `${join(repositoryFolder, 'bin')}:${process.env.PATH}`,
      HOME: repositoryFolder,
      COMMAND_LOG: logPath,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const output = { stdout: '', stderr: '' };

  run.stdout.on('data', (text) => (output.stdout += text));
  run.stderr.on('data', (text) => (output.stderr += text));

  const closed = once(run, 'close');

  return {
    endRun: () => run.kill('SIGTERM'),
    waitForExit: async () =>
    {
      const [status] = await closed;

      return { status: status, ...output };
    },
    // The lines of the log that start with one of the names, in their order.
    readCommands: (...names) =>
    {
      const lines = existsSync(logPath) ? readFileSync(logPath, 'utf8').split('\n') : [];

      return lines.filter((line) => names.some((name) => line.startsWith(`${name} `)));
    },
  };
};

export const runTestScript = (...startArguments) => startTestScript(...startArguments).waitForExit();

// Hands the folder of a new repository with the branch main to the test, returns what the test does, and deletes the
// folder after it. A script has to work in a checkout of any path, so the folder has a blank and a pattern in its name.
export const withTestRepository = async (testRepository) =>
{
  const repositoryFolder = await mkdtemp(join(tmpdir(), 'rattlevel [test] '));

  try
  {
    runGit(repositoryFolder, ['init', '--quiet', '--initial-branch=main']);

    return await testRepository(repositoryFolder);
  }
  finally
  {
    await rm(repositoryFolder, { recursive: true, force: true });
  }
};

// Starts the command in a repository of its own that holds the scripts and these files, and hands the run to the test,
// or waits for the exit without one. The repository goes once the test returns, so the test waits for the exit and
// reads the commands before.
export const withTestScript = (
  files,
  command,
  environment = {},
  testRun = ({ waitForExit }) => waitForExit(),
) => withTestRepository(async (repositoryFolder) =>
{
  await writeTestFiles(repositoryFolder, files);

  return testRun({ repositoryFolder: repositoryFolder, ...startTestScript(repositoryFolder, command, environment) });
});

// A bell for bin/ with a registry, which the file registry.json at the root of the checkout describes: `versions` holds
// the versions of a crate, and `faults` the code of the fault that the registry answers for one.
//
// Its `pack` takes all of a folder but the notes, with versions in place of paths. Its `install` takes a crate from the
// registry unless that has a fault, and writes what it took into the lock, but where CI is set only when asked to.
export const registryBell = `#!/usr/bin/env node
const { execFileSync } = require('node:child_process');
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const answer = (value) =>
{
  console.log(JSON.stringify(value));
  process.exit(value.ok ? 0 : 1);
};
const refuse = (code, message) => answer({ ok: false, error: { code, message } });

const [command, ...options] = process.argv.slice(2);
const { versions, faults } = JSON.parse(readFileSync(join(process.env.HOME, 'registry.json'), 'utf8'));

if (command === 'info' && options.length === 2 && options[1] === '--json')
{
  const [name] = options;

  if (name in faults)
  {
    refuse(faults[name], 'the registry does not answer');
  }

  if (!(name in versions))
  {
    refuse('not-found', 'no such package');
  }

  answer({ ok: true, result: { document: { versions: versions[name].map((version) => ({ version })) } } });
}

const manifestText = readFileSync('rattlebell.json', 'utf8');
const manifest = JSON.parse(manifestText);

if (command === 'pack' && options.join(' ') === '--overwrite --json')
{
  const filePath = join(process.cwd(), manifest.name + '.tgz');
  const entries = Object.entries(manifest.dependencies).map(([name, source]) => [name, source.version ?? source]);

  if (existsSync('unpackable'))
  {
    refuse('license-missing', 'the package has no license');
  }

  if (existsSync('fatal'))
  {
    console.error('bell needs another Node.js');
    process.exit(1);
  }

  writeFileSync('rattlebell.json', JSON.stringify({ ...manifest, dependencies: Object.fromEntries(entries) }));
  execFileSync('tar', ['-czf', filePath, 'rattlebell.json', 'src']);
  writeFileSync('rattlebell.json', manifestText);
  answer({ ok: true, result: { filePath } });
}

if (command === 'install' && options.includes('--json'))
{
  if (process.env.CI === 'true' && !options.includes('--no-frozen-lockfile'))
  {
    refuse('lockfile-frozen', 'the project has no lock to install from');
  }

  for (const [name, source] of Object.entries(manifest.dependencies))
  {
    if (typeof source === 'string' && name in faults)
    {
      refuse(faults[name], name + ' has no version for ' + source);
    }

    if (source.path !== undefined && !existsSync(join(source.path, 'rattlebell.json')))
    {
      refuse('manifest-not-found', source.path + ' holds no package');
    }
  }

  writeFileSync('rattlebell.lock', JSON.stringify(manifest.dependencies));
  answer({ ok: true, result: {} });
}

process.exit(2);
`;

// A uname for bin/ that tells the machine which SYSTEM and MACHINE name, as runs_programs of scripts/shared.sh asks it.
export const uname = `#!/usr/bin/env bash
case "$1" in
  -s) echo "$SYSTEM" ;;
  -m) echo "$MACHINE" ;;
esac
`;

export const linux = { SYSTEM: 'Linux', MACHINE: 'x86_64' };
export const mac = { SYSTEM: 'Darwin', MACHINE: 'arm64' };

// The files of a checkout that pins this bell and holds it as pnpm installs it, which find_bell of scripts/shared.sh
// reads.
export const buildInstalledBell = (bell, modulesFolder = 'node_modules') => ({
  'package.json': '{ "devDependencies": { "rattlebell": "1.1.0" } }\n',
  [`${modulesFolder}/.bin/bell`]: bell,
  [`${modulesFolder}/rattlebell/package.json`]: '{ "version": "1.1.0" }\n',
});

// Hands the test a repository whose main, and origin/main with it, holds one commit: the scripts, and these files.
export const withTestFiles = (files, testRepository) => withTestRepository(async (repositoryFolder) =>
{
  await writeTestFiles(repositoryFolder, files);
  runGit(repositoryFolder, ['add', '.']);
  runGit(repositoryFolder, ['commit', '--quiet', '--message', 'feat(hex): add the package']);
  runGit(repositoryFolder, ['update-ref', 'refs/remotes/origin/main', 'main']);

  return testRepository(repositoryFolder);
});

// The same with the package hex at 0.1.0 and the changelog.
export const withTestPackage = (changelog, testRepository) =>
{
  const files = {
    'packages/hex/rattlebell.json': '{ "name": "rattlebell__hex", "version": "0.1.0" }\n',
    'packages/hex/CHANGELOG.md': changelog,
  };

  return withTestFiles(files, testRepository);
};
