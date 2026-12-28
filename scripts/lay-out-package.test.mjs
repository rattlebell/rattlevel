import assert from 'node:assert/strict';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { withTestScript } from './release/test-repository.mjs';

// A bell that packs all of a folder but the notes, with versions in place of paths, and whose install finds a version
// of a package from the registry only where registry.json, beside the packages, gives it no fault. It writes what it
// took into the lock, but where CI is set only when asked to.
const bell = `#!/usr/bin/env node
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
  const faults = JSON.parse(readFileSync('../registry.json', 'utf8'));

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
const layOutPackage = ({ faults = {}, files = {}, refType = 'branch' } = {}) =>
{
  const checkoutFiles = {
    'bin/bell': bell,
    'registry.json': JSON.stringify(faults),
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

  const failedCases = [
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
