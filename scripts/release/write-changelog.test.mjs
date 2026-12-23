import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';

import {
  commitTestPackage,
  gitEnvironment,
  mergeTestPullRequest,
  runGit,
  withTestRepository,
} from './test-repository.mjs';

const releasedChangelog = '# Changelog\n\n## 0.0.9\n';

// Clones a repository whose main merged one pull request, through a file:// URL, because git ignores the depth for a
// plain path, and writes the changelog of the package in the clone.
const writeChangelogInClone = async (repositoryFolder, cloneOptions, title) =>
{
  const cloneFolder = join(repositoryFolder, 'clone');

  await commitTestPackage(repositoryFolder, releasedChangelog);
  mergeTestPullRequest(repositoryFolder, { number: 9, title: title });
  runGit(repositoryFolder, ['clone', '--quiet', ...cloneOptions, pathToFileURL(repositoryFolder).href, cloneFolder]);

  const run = spawnSync(process.execPath, ['scripts/write-changelog.mjs', 'hex'], {
    cwd: cloneFolder,
    encoding: 'utf8',
    env: gitEnvironment,
  });

  return {
    status: run.status,
    stdout: run.stdout,
    stderr: run.stderr,
    changelog: await readFile(join(cloneFolder, 'packages', 'hex', 'CHANGELOG.md'), 'utf8'),
  };
};

describe('write-changelog.mjs', () =>
{
  it('refuses a shallow clone, whose log lacks merges, and writes nothing', async () =>
  {
    await withTestRepository(async (repositoryFolder) =>
    {
      const run = await writeChangelogInClone(
        repositoryFolder,
        ['--depth', '1'],
        'feat(hex): decode upper case digits',
      );

      assert.match(run.stderr, /git fetch --unshallow origin/u);
      assert.deepEqual(
        { status: run.status, stdout: run.stdout, changelog: run.changelog },
        { status: 1, stdout: '', changelog: releasedChangelog },
      );
    });
  });

  it('writes the merged pull request in a full clone', async () =>
  {
    await withTestRepository(async (repositoryFolder) =>
    {
      const run = await writeChangelogInClone(repositoryFolder, [], 'feat(hex): decode upper case digits');

      assert.equal(run.status, 0);
      assert.match(run.changelog, /^## 0\.1\.0\n\n### Features\n\n- decode upper case digits \(#9\)$/mu);
    });
  });

  it('asks for the line of a revert by hand', async () =>
  {
    await withTestRepository(async (repositoryFolder) =>
    {
      const run = await writeChangelogInClone(repositoryFolder, [], 'revert(hex): decode upper case digits');

      assert.equal(run.status, 1);
      assert.match(run.stdout, /^#9 revert\(hex\): decode upper case digits: it takes back another pull request/mu);
    });
  });
});
