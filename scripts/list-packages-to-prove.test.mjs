import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { runGit, runTestScript, withTestFiles } from './release/test-repository.mjs';

// A bell whose registry holds two packages, and has no answer for a third one.
const bell = `#!/usr/bin/env node
const versions = { rattlebell__hex: ['0.1.0', '0.1.1'], rattlebell__json: ['0.1.0'] };
const [command, name, option] = process.argv.slice(2);

if (command !== 'info' || option !== '--json')
{
  process.exit(2);
}

const [code, message] = name === 'rattlebell__down'
  ? ['registry-unreachable', 'the registry does not answer']
  : ['not-found', 'no such package'];
const answer = name in versions
  ? { ok: true, result: { document: { versions: versions[name].map((version) => ({ version })) } } }
  : { ok: false, error: { code, message } };

console.log(JSON.stringify(answer));
process.exit(answer.ok ? 0 : 1);
`;

const formatManifest = (name, version) => `${JSON.stringify({ name: `rattlebell__${name}`, version: version })}\n`;

// hex stands at a published version, json at the one that comes next, and url and view have had no release.
const checkoutFiles = {
  'bin/bell': bell,
  'packages/down/rattlebell.json': formatManifest('down', '0.1.0'),
  'packages/hex/rattlebell.json': formatManifest('hex', '0.1.1'),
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
