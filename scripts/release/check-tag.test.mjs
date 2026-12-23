import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';

import {
  commitTestPackage,
  gitEnvironment,
  mergeTestPullRequest,
  runGit,
  withTestRepository,
} from './test-repository.mjs';

const sectionChangelog = '# Changelog\n\n## 0.1.0\n';

const fixPullRequest = { number: 20, title: 'fix(hex): refuse an odd count of digits' };

// By its relative path under an exported CDPATH, as a releaser may call it.
const runCheckTag = (repositoryFolder, tag) =>
{
  const run = spawnSync('scripts/check-tag.sh', [tag], {
    cwd: repositoryFolder,
    encoding: 'utf8',
    env: { ...gitEnvironment, CDPATH: '.' },
  });

  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
};

const assertAccepted = (run) =>
{
  assert.deepEqual(run, { status: 0, stdout: 'hex\n', stderr: '' });
};

const assertRefused = (run, messagePattern) =>
{
  assert.match(run.stderr, messagePattern);
  assert.deepEqual({ status: run.status, stdout: run.stdout }, { status: 1, stdout: '' });
};

describe('check-tag.sh', () =>
{
  it('prints the name of the package, also by its relative path under an exported CDPATH', async () =>
  {
    await withTestRepository(async (repositoryFolder) =>
    {
      await commitTestPackage(repositoryFolder, sectionChangelog);
      runGit(repositoryFolder, ['tag', 'hex-v0.1.0']);

      assertAccepted(runCheckTag(repositoryFolder, 'hex-v0.1.0'));
    });
  });

  // The cases of a later release hold an older section, those of a first release the one section alone.
  const unnamedCases = [
    { name: 'a fix in a first release', pullRequest: fixPullRequest, olderSection: '' },
    { name: 'a fix in a later release', pullRequest: fixPullRequest, olderSection: '\n## 0.0.9\n' },
    {
      name: 'a revert, which is to write by hand',
      pullRequest: { number: 20, title: 'revert(hex): decode upper case digits' },
      olderSection: '\n## 0.0.9\n',
    },
  ];

  for (const testCase of unnamedCases)
  {
    it(`refuses the tag until the changelog names every pull request merged up to it, for ${testCase.name}`, async () =>
    {
      await withTestRepository(async (repositoryFolder) =>
      {
        await commitTestPackage(
          repositoryFolder,
          `${sectionChangelog}\n- keep the padding (#19)\n${testCase.olderSection}`,
        );
        mergeTestPullRequest(repositoryFolder, { number: 19, title: 'fix(hex): keep the padding' });
        mergeTestPullRequest(repositoryFolder, testCase.pullRequest);
        runGit(repositoryFolder, ['tag', 'hex-v0.1.0']);

        assertRefused(
          runCheckTag(repositoryFolder, 'hex-v0.1.0'),
          /does not name #20: node scripts\/write-changelog\.mjs hex /u,
        );
      });

      await withTestRepository(async (repositoryFolder) =>
      {
        await commitTestPackage(
          repositoryFolder,
          `${sectionChangelog}\n- keep the padding, and more (#19, #20)\n${testCase.olderSection}`,
        );
        mergeTestPullRequest(repositoryFolder, { number: 19, title: 'fix(hex): keep the padding' });
        mergeTestPullRequest(repositoryFolder, testCase.pullRequest);
        runGit(repositoryFolder, ['tag', 'hex-v0.1.0']);

        assertAccepted(runCheckTag(repositoryFolder, 'hex-v0.1.0'));
      });
    });
  }

  it('passes over a pull request that reached origin/main after the tagged commit', async () =>
  {
    await withTestRepository(async (repositoryFolder) =>
    {
      await commitTestPackage(repositoryFolder, sectionChangelog);
      runGit(repositoryFolder, ['tag', 'hex-v0.1.0']);
      mergeTestPullRequest(repositoryFolder, fixPullRequest);
      runGit(repositoryFolder, ['checkout', '--quiet', 'hex-v0.1.0']);

      assertAccepted(runCheckTag(repositoryFolder, 'hex-v0.1.0'));
    });
  });

  it('refuses the tip of a release branch that merged main in, and judges its merge on main', async () =>
  {
    await withTestRepository(async (repositoryFolder) =>
    {
      await commitTestPackage(repositoryFolder, sectionChangelog);
      runGit(repositoryFolder, ['branch', 'release/hex']);
      mergeTestPullRequest(repositoryFolder, fixPullRequest);
      runGit(repositoryFolder, ['checkout', '--quiet', 'release/hex']);
      runGit(repositoryFolder, ['merge', '--quiet', '--no-ff', '--message', "Merge branch 'main'", 'main']);
      runGit(repositoryFolder, ['tag', 'hex-v0.1.0']);
      runGit(repositoryFolder, ['checkout', '--quiet', 'main']);
      runGit(repositoryFolder, ['merge', '--quiet', '--no-ff', '--message', 'Merge the release', 'release/hex']);
      runGit(repositoryFolder, ['update-ref', 'refs/remotes/origin/main', 'main']);

      assertRefused(runCheckTag(repositoryFolder, 'hex-v0.1.0'), /is not on the first-parent line of origin\/main: /u);

      runGit(repositoryFolder, ['tag', '--force', 'hex-v0.1.0', 'main']);

      assertRefused(runCheckTag(repositoryFolder, 'hex-v0.1.0'), /does not name #20: /u);
    });
  });

  const refusedCases = [
    {
      name: 'a version without its section',
      changelog: '# Changelog\n\n## 0.0.9\n',
      tag: 'hex-v0.1.0',
      messagePattern: /holds no section of the version 0\.1\.0: write it with node scripts\/write-changelog\.mjs hex$/mu,
    },
    {
      name: 'a version that differs from the manifest',
      changelog: sectionChangelog,
      tag: 'hex-v0.2.0',
      messagePattern: /has the version 0\.1\.0, not 0\.2\.0$/mu,
    },
    {
      name: 'a name out of the rule of a package folder',
      changelog: sectionChangelog,
      tag: 'Hex-v0.1.0',
      messagePattern: /Hex names no package folder: <name> takes a-z, 0-9 and _ only$/mu,
    },
  ];

  for (const testCase of refusedCases)
  {
    it(`refuses ${testCase.name}`, async () =>
    {
      await withTestRepository(async (repositoryFolder) =>
      {
        await commitTestPackage(repositoryFolder, testCase.changelog);
        runGit(repositoryFolder, ['tag', testCase.tag]);

        assertRefused(runCheckTag(repositoryFolder, testCase.tag), testCase.messagePattern);
      });
    });
  }
});
