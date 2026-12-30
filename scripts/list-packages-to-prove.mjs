// Prints the packages that this run of CI proves with scripts/check-verified-build.sh the way rattlebell.com will, by
// the names of their folders, as one line of JSON such as ["rattlevel_sqlite"]. Its argument is the path of bell.
//
// They are those the merge at HEAD changes, on main or for a pull request, and that one of these holds for:
//
// - The registry does not hold their version yet. No other version can still go out.
// - They have specs, lemmas, or proofs of their own. Whether bell packs all that a contract rests on shows in this form
//   alone, so each change of such a package is proved in it, and not only the one that releases it.
import { loadChangedPackageNames, loadManifest } from './release/checkout.mjs';
import { hasOwnProofFiles, isPublished, readPathArguments } from './root-check.mjs';

const [bellPath] = readPathArguments('bell');

const hasUnpublishedVersion = async (packageName) =>
{
  const manifestLoad = await loadManifest(packageName);

  if (!manifestLoad.isLoaded)
  {
    throw new Error(manifestLoad.failure);
  }

  return !isPublished(bellPath, manifestLoad.manifest);
};

const listPackagesToProve = async () =>
{
  // GitHub checks out a pull request as its merge into the base, so the first parent is what stood before in both runs.
  const changedPackageNames = await loadChangedPackageNames('HEAD^1');
  const packageNames = [];

  for (const packageName of changedPackageNames)
  {
    if (hasOwnProofFiles(packageName) || (await hasUnpublishedVersion(packageName)))
    {
      packageNames.push(packageName);
    }
  }

  console.log(JSON.stringify(packageNames));
};

await listPackagesToProve();
