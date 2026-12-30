// Makes a folder that scripts/check-verified-build.sh proves the way rattlebell.com proves a published version: the
// package as bell packs it, below no program, with the compiler of the test program and a lock of its own. Its
// arguments are the path of bell, the folder of the package, and the folder to make. That one stands nowhere yet, and
// lies beside tests/, so that the paths of the test program lead to the packages from there too.
//
// The lock takes each dependency from the registry, in the newest version bell installs today, as the platform does. In
// two cases the packages of this repository come by path, and then all of them, since bell refuses a crate that one
// build takes by path and from the registry:
//
// - Where no version can be taken yet, as in a release of several packages at once.
// - Where the version of the package is out and it has specs, lemmas, or proofs of its own. What it holds now goes out
//   with a later version, and its proofs may rest on contracts that the others state since their last release.
//
// The run of a release tag, which GITHUB_REF_TYPE tells, takes no path, so nothing goes out on a proof the platform
// does not make. Set GITHUB_REF_TYPE=tag on a machine to ask what the platform says of a version that is out.
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { askBell, hasOwnProofFiles, isPublished, readPathArguments, root } from './root-check.mjs';

const [bellPath, packageFolder, packedFolder] = readPathArguments('bell', 'package', 'folder');
const packageName = basename(packageFolder);
const packedManifestPath = join(packedFolder, 'rattlebell.json');
const canTakePaths = process.env.GITHUB_REF_TYPE !== 'tag';

// The faults of an install that finds no version to take: no package, none in the range, none there that is not yanked,
// and none that the platform accepted.
const missingVersionCodes = ['not-found', 'version-unsatisfied', 'version-yanked', 'version-not-accepted'];

const loadJson = async (path) => JSON.parse(await readFile(path, 'utf8'));

const unpackPackage = async () =>
{
  await mkdir(packedFolder);

  const pack = askBell(bellPath, packageFolder, ['pack', '--overwrite']);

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

  // Without the option, bell writes no lock where the environment sets CI.
  return askBell(bellPath, packedFolder, ['install', '--no-frozen-lockfile']);
};

// Installs with the packages of this repository from the registry or by path, as the header says, and tells which.
const installFromRegistryOrPaths = async (manifest, dependencies, paths) =>
{
  const installByPath = async (reason) => ({
    install: await installDependencies(manifest, { ...dependencies, ...paths }),
    source: `the packages of this repository by path, which the platform does not do: ${reason}`,
  });

  if (canTakePaths && hasOwnProofFiles(packageName) && isPublished(bellPath, manifest))
  {
    return await installByPath(`${manifest.version} is out, and the registry can lack what they state since`);
  }

  const install = await installDependencies(manifest, dependencies);

  if (canTakePaths && !install.ok && missingVersionCodes.includes(install.error.code))
  {
    return await installByPath(install.error.message);
  }

  return { install: install, source: 'every dependency from the registry, as on the platform' };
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
  const { install, source } = await installFromRegistryOrPaths(manifest, dependencies, paths);

  if (!install.ok)
  {
    throw new Error(`${packageName}: bell install: ${install.error.message}`);
  }

  console.log(`lay-out-package.mjs: ${packageName} as bell packs it, ${source}`);
};

await layOutPackage();
