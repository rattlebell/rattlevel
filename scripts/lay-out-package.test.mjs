import assert from 'node:assert/strict';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { registryBell, withTestScript } from './release/test-repository.mjs';

const appManifest = {
  name: 'rattlebell__app',
  version: '0.2.0',
  dependencies: {
    beasync: '0.1.0',
    rattlebell__hex: { path: '../hex', version: '^0.1.0' },
    rattlebell__http: { path: '../http', version: '^0.2.0' },
    rattlebell__url: '^0.1.0',
  },
};

const testManifest = {
  name: 'tests',
  rattle: 'rattle-foundation@1.0.0',
  minimumReleaseAgeExclude: ['rattlebell__*'],
  dependencies: {
    beasync: '0.1.0',
    rattlebell__app: { path: '../packages/app' },
    rattlebell__hex: { path: '../packages/hex' },
    rattlebell__http: { path: '../packages/http' },
    rattlebell__view: { path: '../packages/view' },
  },
};

const registryDependencies = {
  beasync: '0.1.0',
  rattlebell__hex: '^0.1.0',
  rattlebell__http: '^0.2.0',
  rattlebell__url: '^0.1.0',
};

const pathDependencies = {
  ...registryDependencies,
  rattlebell__hex: { path: '../packages/hex' },
  rattlebell__http: { path: '../packages/http' },
};

// Lays out the package app as a job of CI does. Its folder holds a note that bell does not pack. Returns the run with
// the text of each file in .packed-app by its path, and that of its lock, undefined for none.
const layOutPackage = ({ versions = {}, faults = {}, files = {}, refType = 'branch' } = {}) =>
{
  const checkoutFiles = {
    'bin/bell': registryBell,
    'registry.json': JSON.stringify({ versions, faults }),
    'packages/app/rattlebell.json': JSON.stringify(appManifest),
    'packages/app/src/lib.rt': 'pub fn app() {}\n',
    'packages/app/notes.md': 'not packed\n',
    'packages/hex/rattlebell.json': '{}',
    'packages/http/rattlebell.json': '{}',
    'tests/rattlebell.json': JSON.stringify(testManifest),
    ...files,
  };
  const command = [process.execPath, 'scripts/lay-out-package.mjs', 'bin/bell', 'packages/app', '.packed-app'];
  const environment = { CI: 'true', GITHUB_REF_TYPE: refType };

  return withTestScript(checkoutFiles, command, environment, async ({ waitForExit, repositoryFolder }) =>
  {
    const run = await waitForExit();
    const packedFolder = join(repositoryFolder, '.packed-app');
    const packedPaths = globSync('**/*.*', { cwd: packedFolder });
    const packedFiles = Object.fromEntries(
      packedPaths.map((path) => [path, readFileSync(join(packedFolder, path), 'utf8')]),
    );

    return {
      ...run,
      packedFiles: packedFiles,
      lock: packedFiles['rattlebell.lock'],
      hasLeftTarball: existsSync(join(repositoryFolder, 'packages', 'app', 'rattlebell__app.tgz')),
    };
  });
};

describe('lay-out-package.mjs', () =>
{
  it('makes a program of what bell packs, with the pins of the test program and the registry for a source', async () =>
  {
    const { status, stdout, stderr, packedFiles, lock, hasLeftTarball } = await layOutPackage();
    const { rattle, minimumReleaseAgeExclude } = testManifest;

    assert.deepEqual({ status, stderr, hasLeftTarball }, { status: 0, stderr: '', hasLeftTarball: false });
    assert.match(stdout, /^lay-out-package\.mjs: app as bell packs it, every dependency from the registry/u);
    assert.deepEqual(Object.keys(packedFiles).sort(), ['rattlebell.json', 'rattlebell.lock', 'src/lib.rt']);
    assert.deepEqual(JSON.parse(packedFiles['rattlebell.json']), {
      name: 'rattlebell__app',
      version: '0.2.0',
      rattle: rattle,
      minimumReleaseAgeExclude: minimumReleaseAgeExclude,
      dependencies: registryDependencies,
    });
    assert.deepEqual(JSON.parse(lock), registryDependencies);
  });

  for (const code of ['not-found', 'version-unsatisfied', 'version-yanked', 'version-not-accepted'])
  {
    const faults = { rattlebell__http: code };

    it(`takes all packages of the repository by path where the registry answers ${code}, and says so`, async () =>
    {
      const { status, stdout, lock } = await layOutPackage({ faults });

      assert.equal(status, 0);
      assert.match(stdout, /by path, which the platform does not do: rattlebell__http has no version for \^0\.2\.0/u);
      assert.deepEqual(JSON.parse(lock), pathDependencies);
    });

    it(`fails in the run of a release tag where the registry answers ${code}, and leaves no lock`, async () =>
    {
      const { status, stdout, stderr, lock } = await layOutPackage({ faults, refType: 'tag' });

      assert.deepEqual({ status, stdout, lock }, { status: 1, stdout: '', lock: undefined });
      assert.match(stderr, /bell install: rattlebell__http has no version for \^0\.2\.0/u);
    });
  }

  const withThisVersion = { rattlebell__app: ['0.1.0', '0.2.0'] };
  const withEarlierVersion = { rattlebell__app: ['0.1.0'] };
  const contracts = { 'packages/app/specs/Lib.antt': 'the words\n' };
  const tacticAlone = { 'packages/app/proofs/Lib.antt': 'the tactic\n' };

  it('takes all packages of the repository by path where a package with contracts is out, and says so', async () =>
  {
    const { status, stdout, lock } = await layOutPackage({ versions: withThisVersion, files: contracts });

    assert.equal(status, 0);
    assert.match(stdout, /by path, which the platform does not do: 0\.2\.0 is out/u);
    assert.deepEqual(JSON.parse(lock), pathDependencies);
  });

  const registryCases = [
    { name: 'with contracts whose version is not out', versions: withEarlierVersion, files: contracts },
    { name: 'without contracts whose version is out', versions: withThisVersion, files: tacticAlone },
    { name: 'in the run of a release tag', versions: withThisVersion, files: contracts, refType: 'tag' },
  ];

  for (const { name, versions, files, refType } of registryCases)
  {
    it(`takes them from the registry for a package ${name}`, async () =>
    {
      const { status, stdout, lock } = await layOutPackage({ versions, files, refType });

      assert.equal(status, 0);
      assert.match(stdout, /every dependency from the registry/u);
      assert.deepEqual(JSON.parse(lock), registryDependencies);
    });
  }

  const failedCases = [
    {
      name: 'a registry that does not answer whether the version is out',
      faults: { rattlebell__app: 'registry-unreachable' },
      files: contracts,
      text: /bell info rattlebell__app: the registry does not answer/u,
    },
    {
      name: 'a package bell does not pack',
      files: { 'packages/app/unpackable': '' },
      text: /bell pack: the package has no license/u,
    },
    {
      name: 'a bell that ends without an answer',
      files: { 'packages/app/fatal': '' },
      text: /bell pack --overwrite ended without an answer: bell needs another Node\.js/u,
    },
    {
      name: 'a version from elsewhere that no path stands in for',
      faults: { rattlebell__url: 'version-unsatisfied' },
      text: /bell install: rattlebell__url has no version for \^0\.1\.0/u,
    },
    {
      name: 'another fault of an install, without a try by path',
      faults: { rattlebell__http: 'registry-unreachable' },
      text: /bell install: rattlebell__http has no version/u,
    },
  ];

  for (const { name, faults, files, text } of failedCases)
  {
    it(`fails on ${name}, and leaves no lock`, async () =>
    {
      const { status, stdout, stderr, lock } = await layOutPackage({ faults, files });

      assert.deepEqual({ status, stdout, lock }, { status: 1, stdout: '', lock: undefined });
      assert.match(stderr, text);
    });
  }
});
