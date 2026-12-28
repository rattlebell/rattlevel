// Prints the packages that this run of CI proves with scripts/check-verified-build.sh the way rattlebell.com will, by
// the names of their folders, as one line of JSON such as ["rattlevel_sqlite"]. Its argument is the path of bell.
//
// They are those the merge at HEAD changes, on main or for a pull request, whose version the registry does not hold
// yet, since no other version can still go out. In the run of a release tag, which GITHUB_REF_TYPE tells, there are
// none: publish.yml proves the package of the tag itself.
import { formatManifestFailure, loadChangedPackageNames, loadManifest } from './release/checkout.mjs';
import { askBell, root } from './root-check.mjs';

const [bellPath] = process.argv.slice(2);

if (bellPath === undefined)
{
  throw new Error('usage: node scripts/list-packages-to-prove.mjs <bell>');
}

const loadPublishedVersions = (crateName) =>
{
  const answer = askBell(bellPath, root, ['info', crateName]);

  if (answer.ok)
  {
    return answer.result.document.versions.map(({ version }) => version);
  }

  if (answer.error.code === 'not-found')
  {
    return [];
  }

  throw new Error(`bell info ${crateName}: ${answer.error.message}`);
};

const isPublished = async (packageName) =>
{
  const manifestLoad = await loadManifest(packageName);

  if (!manifestLoad.isLoaded)
  {
    throw new Error(formatManifestFailure(packageName, manifestLoad.failure));
  }

  const { name, version } = manifestLoad.manifest;

  return loadPublishedVersions(name).includes(version);
};

const listPackagesToProve = async () =>
{
  // GitHub checks out a pull request as its merge into the base, so the first parent is what stood before in both runs.
  const changedPackageNames = process.env.GITHUB_REF_TYPE === 'tag' ? [] : await loadChangedPackageNames('HEAD^1');
  const packageNames = [];

  for (const packageName of changedPackageNames)
  {
    if (!(await isPublished(packageName)))
    {
      packageNames.push(packageName);
    }
  }

  console.log(JSON.stringify(packageNames));
};

await listPackagesToProve();
