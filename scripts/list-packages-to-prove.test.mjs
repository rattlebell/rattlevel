import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { registryBell, runGit, runTestScript, withTestFiles } from './release/test-repository.mjs';

const formatManifest = (name, version) => `${JSON.stringify({ name: `rattlebell__${name}`, version: version })}\n`;

// hex and base64 stand at a published version, json at the one that comes next, and url and view have had no release.
// base64 alone states contracts: each of the others has the one file of proofs that every package carries.
const registry = {
  versions: { rattlebell__base64: ['0.1.0'], rattlebell__hex: ['0.1.0', '0.1.1'], rattlebell__json: ['0.1.0'] },
  faults: { rattlebell__down: 'registry-unreachable' },
};
const checkoutFiles = {
  'bin/bell': registryBell,
  'registry.json': JSON.stringify(registry),
  'packages/base64/rattlebell.json': formatManifest('base64', '0.1.0'),
  'packages/base64/proofs/Lib.antt': 'the tactic\n',
  'packages/base64/specs/Lib.antt': 'the words\n',
  'packages/down/rattlebell.json': formatManifest('down', '0.1.0'),
  'packages/hex/rattlebell.json': formatManifest('hex', '0.1.1'),
  'packages/hex/proofs/Lib.antt': 'the tactic\n',
  'packages/json/rattlebell.json': formatManifest('json', '0.1.1'),
  'packages/json/escape.rt': 'pub fn escape() {}\n\npub fn unescape() {}\n',
  'packages/url/rattlebell.json': formatManifest('url', '0.1.0'),
  'packages/view/rattlebell.json': formatManifest('view', '0.1.0'),
};

// The list in a repository whose last commit holds what changeFiles does in its folder, and deletes url.
const listPackagesAfter = (changeFiles) =>
  withTestFiles(checkoutFiles, async (repositoryFolder) =>
  {
    await changeFiles(repositoryFolder);
    runGit(repositoryFolder, ['rm', '--quiet', '-r', 'packages/url']);
    runGit(repositoryFolder, ['add', '.']);
    runGit(repositoryFolder, ['commit', '--quiet', '--message', 'feat(hex): say more']);

    const command = [process.execPath, 'scripts/list-packages-to-prove.mjs', 'bin/bell'];

    return await runTestScript(repositoryFolder, command);
  });

// The list after a commit that writes a file into the folder of each of these packages.
const listPackages = (changedPackageNames) =>
  listPackagesAfter(async (repositoryFolder) =>
  {
    for (const packageName of changedPackageNames)
    {
      // Git quotes such a name unless it is asked not to.
      await writeFile(join(repositoryFolder, 'packages', packageName, 'größe.md'), 'more\n');
    }
  });

const assertListed = async (run, packageNames) =>
{
  assert.deepEqual(await run, { status: 0, stdout: `${JSON.stringify(packageNames)}\n`, stderr: '' });
};

describe('list-packages-to-prove.mjs', () =>
{
  it('lists the packages the last merge changes whose version the registry lacks, and no other', async () =>
  {
    await assertListed(listPackages(['view', 'hex', 'json']), ['json', 'view']);
    await assertListed(listPackages(['view']), ['view']);
    await assertListed(listPackages(['hex']), []);
  });

  it('lists a package with contracts that the last merge changes, also where its version is out', async () =>
  {
    await assertListed(listPackages(['base64', 'hex']), ['base64']);
  });

  it('lists both packages of a file that moves from one to the other', async () =>
  {
    const run = listPackagesAfter((repositoryFolder) =>
    {
      runGit(repositoryFolder, ['mv', 'packages/json/escape.rt', 'packages/view/escape.rt']);
    });

    await assertListed(run, ['json', 'view']);
  });

  it('fails on a registry that does not answer, and lists nothing', async () =>
  {
    const { status, stdout, stderr } = await listPackages(['down', 'view']);

    assert.deepEqual({ status, stdout }, { status: 1, stdout: '' });
    assert.match(stderr, /bell info rattlebell__down: the registry does not answer/u);
  });
});
