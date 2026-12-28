import { execFileSync } from 'node:child_process';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  buildMergeLogArguments,
  findUnnamedPullRequestNumbers,
  hasChangelogSection,
  parseMergeLog,
} from './changelog.mjs';

const rootFolder = join(import.meta.dirname, '..', '..');

const findPackageFilePath = (packageName, fileName) =>
{
  return join(rootFolder, 'packages', packageName, fileName);
};

const loadOptionalText = async (path) =>
{
  try
  {
    return await readFile(path, 'utf8');
  }
  catch (e)
  {
    if (e.code === 'ENOENT')
    {
      return null;
    }

    throw e;
  }
};

// null for a text that is no JSON.
const parseOptionalJson = (text) =>
{
  try
  {
    return JSON.parse(text);
  }
  catch (e)
  {
    if (e instanceof SyntaxError)
    {
      return null;
    }

    throw e;
  }
};

// null when the package has no changelog yet.
export const loadChangelog = async (packageName) =>
{
  return await loadOptionalText(findPackageFilePath(packageName, 'CHANGELOG.md'));
};

export const saveChangelog = async (packageName, changelog) =>
{
  await writeFile(findPackageFilePath(packageName, 'CHANGELOG.md'), changelog);
};

// Judges the name before it builds a path from it, so a caller asks this before anything else of the package.
export const loadManifest = async (packageName) =>
{
  if (!/^[a-z0-9_]+$/u.test(packageName))
  {
    return { isLoaded: false, failure: 'name-malformed' };
  }

  const manifestText = await loadOptionalText(findPackageFilePath(packageName, 'rattlebell.json'));

  if (manifestText === null)
  {
    return { isLoaded: false, failure: 'manifest-missing' };
  }

  const manifest = parseOptionalJson(manifestText);

  if (typeof manifest?.name !== 'string' || typeof manifest.version !== 'string')
  {
    return { isLoaded: false, failure: 'manifest-malformed' };
  }

  return { isLoaded: true, manifest: { name: manifest.name, version: manifest.version } };
};

export const formatManifestFailure = (packageName, failure) =>
{
  switch (failure)
  {
    case 'name-malformed':
      return `${packageName} names no package folder: <name> takes a-z, 0-9 and _ only`;
    case 'manifest-missing':
      return `packages/${packageName}/rattlebell.json does not exist`;
    case 'manifest-malformed':
      return `packages/${packageName}/rattlebell.json is no JSON object with a name and a version`;
    default:
      throw new Error(`No text for the failure ${failure}.`);
  }
};

const readGit = (gitArguments) =>
{
  return execFileSync('git', gitArguments, { cwd: rootFolder, encoding: 'utf8' });
};

// The folders of the packages that differ between the revision and HEAD, by name, without one that HEAD no longer holds.
export const loadChangedPackageNames = async (baseRevision) =>
{
  const changedPaths = readGit(['diff', '--name-only', '-z', baseRevision, 'HEAD', '--', 'packages']).split('\0');
  const packageNames = await readdir(join(rootFolder, 'packages'));

  return packageNames
    .filter((packageName) => changedPaths.some((path) => path.startsWith(`packages/${packageName}/`)))
    .sort();
};

// The pull requests merged into the revision, the newest first. git log leaves out the merges at the boundary of a
// shallow clone without a word, so such a clone is refused.
export const loadMergedPullRequests = (revision) =>
{
  if (readGit(['rev-parse', '--is-shallow-repository']).trim() === 'true')
  {
    return { isLoaded: false, failure: 'clone-shallow' };
  }

  return { isLoaded: true, mergedPullRequests: parseMergeLog(readGit(buildMergeLogArguments(revision))) };
};

export const formatMergedPullRequestsFailure = (failure) =>
{
  switch (failure)
  {
    case 'clone-shallow':
      return 'this clone is shallow, so its log lacks merged pull requests: fetch the whole history with git fetch --unshallow origin';
    default:
      throw new Error(`No text for the failure ${failure}.`);
  }
};

// The text of the first fault that keeps the version of the package at the commit from its release, null for none.
// The files are those of the checkout, which has to stand on the commit.
export const findReleaseFault = async (params) =>
{
  const manifestLoad = await loadManifest(params.packageName);

  if (!manifestLoad.isLoaded)
  {
    return formatManifestFailure(params.packageName, manifestLoad.failure);
  }

  const manifest = manifestLoad.manifest;

  if (manifest.version !== params.version)
  {
    return `packages/${params.packageName}/rattlebell.json has the version ${manifest.version}, not ${params.version}`;
  }

  const changelog = (await loadChangelog(params.packageName)) ?? '';

  if (!hasChangelogSection(changelog, params.version))
  {
    return `packages/${params.packageName}/CHANGELOG.md holds no section of the version ${params.version}: write it with node scripts/write-changelog.mjs ${params.packageName}`;
  }

  const pullRequestsLoad = loadMergedPullRequests(params.commit);

  if (!pullRequestsLoad.isLoaded)
  {
    return formatMergedPullRequestsFailure(pullRequestsLoad.failure);
  }

  const unnamedNumbers = findUnnamedPullRequestNumbers({
    changelog: changelog,
    mergedPullRequests: pullRequestsLoad.mergedPullRequests,
    packageName: params.packageName,
    version: params.version,
    crateName: manifest.name,
  });

  if (unnamedNumbers.length > 0)
  {
    const numbersText = unnamedNumbers.map((pullRequestNumber) => `#${pullRequestNumber}`).join(', ');

    return `packages/${params.packageName}/CHANGELOG.md does not name ${numbersText}: node scripts/write-changelog.mjs ${params.packageName} says which lines it lacks`;
  }

  return null;
};
