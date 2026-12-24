import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { devNull, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

// Git takes its repository from a variable such as GIT_DIR before the folder it runs in, so a test passes on none
// of the git variables of its own process, and sets the identity of no person and no configuration of the machine.
export const gitEnvironment = {
  ...Object.fromEntries(Object.entries(process.env).filter((entry) => !entry[0].startsWith('GIT_'))),
  GIT_CONFIG_GLOBAL: devNull,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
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
export const writeTestFiles = async (repositoryFolder, files) =>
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
// the home too. A program in bin/ adds what it is asked to do to the file COMMAND_LOG, a line each.
export const startTestScript = (repositoryFolder, [program, ...programArguments], environment = {}) =>
{
  const logPath = join(repositoryFolder, 'command.log');
  const run = spawn(program, programArguments, {
    cwd: repositoryFolder,
    env: {
      PATH: `${join(repositoryFolder, 'bin')}:${process.env.PATH}`,
      HOME: repositoryFolder,
      COMMAND_LOG: logPath,
      ...environment,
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

// Commits the scripts and the package hex at 0.1.0 with the changelog to main, and moves origin/main there.
export const commitTestPackage = async (repositoryFolder, changelog) =>
{
  await writeTestFiles(repositoryFolder, {
    'packages/hex/rattlebell.json': '{ "name": "rattlebell__hex", "version": "0.1.0" }\n',
    'packages/hex/CHANGELOG.md': changelog,
  });
  runGit(repositoryFolder, ['add', '.']);
  runGit(repositoryFolder, ['commit', '--quiet', '--message', 'feat(hex): add the package']);
  runGit(repositoryFolder, ['update-ref', 'refs/remotes/origin/main', 'main']);
};

// Hands the folder of a new repository with the branch main to the test, returns what the test does, and deletes the
// folder after it.
export const withTestRepository = async (testRepository) =>
{
  const repositoryFolder = await mkdtemp(join(tmpdir(), 'rattlevel-test-'));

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
