import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';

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

// Commits the scripts and the package hex at 0.1.0 with the changelog to main, and moves origin/main there.
export const commitTestPackage = async (repositoryFolder, changelog) =>
{
  const packageFolder = join(repositoryFolder, 'packages', 'hex');

  await cp(join(import.meta.dirname, '..'), join(repositoryFolder, 'scripts'), { recursive: true });
  await mkdir(packageFolder, { recursive: true });
  await writeFile(join(packageFolder, 'rattlebell.json'), '{ "name": "rattlebell__hex", "version": "0.1.0" }\n');
  await writeFile(join(packageFolder, 'CHANGELOG.md'), changelog);
  runGit(repositoryFolder, ['add', '.']);
  runGit(repositoryFolder, ['commit', '--quiet', '--message', 'feat(hex): add the package']);
  runGit(repositoryFolder, ['update-ref', 'refs/remotes/origin/main', 'main']);
};

// Hands the folder of a new repository with the branch main to the test, and deletes it after the test.
export const withTestRepository = async (testRepository) =>
{
  const repositoryFolder = await mkdtemp(join(tmpdir(), 'rattlevel-release-test-'));

  try
  {
    runGit(repositoryFolder, ['init', '--quiet', '--initial-branch=main']);
    await testRepository(repositoryFolder);
  }
  finally
  {
    await rm(repositoryFolder, { recursive: true, force: true });
  }
};
