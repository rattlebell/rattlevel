// Makes the folder .packed-<name> of the root, which no commit holds: the package as rattlebell.com gets it, with the
// compiler of the test program and a lock of its own, for scripts/check-verified-build.sh to prove. Its arguments are
// the path of bell and the folder name of the package.
//
// The lock takes each dependency from the registry, in the newest version bell installs today, as the platform does.
// Where no version can be taken yet, as in a release of several packages at once, the packages of this repository come
// by path: all of them, since bell refuses a crate that one build takes by path and from the registry. The run of a
// release tag, which GITHUB_REF_TYPE tells, takes no path, so nothing goes out on a proof the platform does not make.
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { askBell, root } from './root-check.mjs';

const [bellPath, packageName] = process.argv.slice(2);

if (packageName === undefined)
{
  throw new Error('usage: node scripts/lay-out-package.mjs <bell> <name>');
}

// Beside tests/, so that the paths of the test program lead to the packages from here too.
const packedFolder = join(root, `.packed-${packageName}`);
const packedManifestPath = join(packedFolder, 'rattlebell.json');

// The faults of an install that finds no version to take: no package, none in the range, none the platform accepted.
const missingVersionCodes = ['not-found', 'version-unsatisfied', 'version-not-accepted'];

const loadJson = async (path) => JSON.parse(await readFile(path, 'utf8'));

const unpackPackage = async () =>
{
  await rm(packedFolder, { recursive: true, force: true });
  await mkdir(packedFolder);

  const pack = askBell(bellPath, join(root, 'packages', packageName), ['pack', '--overwrite']);

  if (!pack.ok)
  {
    throw new Error(`${packageName}: bell pack: ${pack.error.message}`);
  }

  execFileSync('tar', ['-xzf', pack.result.filePath, '-C', packedFolder]);
  await rm(pack.result.filePath);
};

const installDependencies = async (manifest, dependencies) =>
{
  await writeFile(packedManifestPath, `${JSON.stringify({ ...manifest, dependencies: dependencies }, null, 2)}\n`);

  return askBell(bellPath, packedFolder, ['install']);
};

const layOutPackage = async () =>
{
  await unpackPackage();

  const { dependencies = {}, ...packedManifest } = await loadJson(packedManifestPath);
  const testManifest = await loadJson(join(root, 'tests', 'rattlebell.json'));
  const manifest = {
    ...packedManifest,
    rattle: testManifest.rattle,
    minimumReleaseAgeExclude: testManifest.minimumReleaseAgeExclude,
  };
  const paths = Object.fromEntries(
    Object.entries(testManifest.dependencies).filter(([name, { path }]) => name in dependencies && path !== undefined),
  );
  let install = await installDependencies(manifest, dependencies);
  let source = 'every dependency from the registry, as on the platform';

  if (!install.ok && missingVersionCodes.includes(install.error.code) && process.env.GITHUB_REF_TYPE !== 'tag')
  {
    source = `the packages of this repository by path, which the platform does not do: ${install.error.message}`;
    install = await installDependencies(manifest, { ...dependencies, ...paths });
  }

  if (!install.ok)
  {
    throw new Error(`${packageName}: bell install: ${install.error.message}`);
  }

  console.log(`lay-out-package.mjs: ${packageName} as bell packs it, ${source}`);
};

await layOutPackage();
