import {
  findUnreleasedChanges,
  formatChangelogHead,
  formatChangelogSection,
  formatGroupHeading,
  hasChangelogSection,
  insertChangelogSection,
} from './release/changelog.mjs';
import {
  formatManifestFailure,
  formatMergedPullRequestsFailure,
  loadChangelog,
  loadManifest,
  loadMergedPullRequests,
  saveChangelog,
} from './release/checkout.mjs';

const refuse = (message) =>
{
  console.error(`write-changelog.mjs: ${message}`);
  process.exitCode = 1;
};

const formatHandwritingRequest = (pullRequest, version) =>
{
  switch (pullRequest.reason)
  {
    case 'summary-markup':
      return `#${pullRequest.number} ${pullRequest.title}: its summary holds a mark of Markdown, so it got no line. Write its line by hand into the section of ${version} under ${formatGroupHeading(pullRequest.group)}, adding that heading where the section lacks it, without the marks and ending in (#${pullRequest.number}), so that the next run takes it as released.`;
    case 'revert':
      return `#${pullRequest.number} ${pullRequest.title}: it takes back another pull request, so it got no line. Where the line of the pull request it reverts stands in no released section, put in its place one line in the section of ${version} that says it was taken back, ending in both numbers, such as (#5, #6) where #6 reverts #5. Else write a line into that section for what is gone, ending in (#${pullRequest.number}). The next run then takes it as released.`;
    default:
      throw new Error(`No text for the reason ${pullRequest.reason}.`);
  }
};

const writeChangelog = async () =>
{
  if (process.argv.length !== 3)
  {
    refuse('usage: node scripts/write-changelog.mjs <name>, with the folder name of the package');

    return;
  }

  const packageName = process.argv[2];
  const manifestLoad = await loadManifest(packageName);

  if (!manifestLoad.isLoaded)
  {
    refuse(formatManifestFailure(packageName, manifestLoad.failure));

    return;
  }

  // Not HEAD: a release branch may stand behind main, and a pull request that merged since is part of the release all
  // the same.
  const pullRequestsLoad = loadMergedPullRequests('origin/main');

  if (!pullRequestsLoad.isLoaded)
  {
    refuse(formatMergedPullRequestsFailure(pullRequestsLoad.failure));

    return;
  }

  const manifest = manifestLoad.manifest;
  const changelogPath = `packages/${packageName}/CHANGELOG.md`;
  const changelog = (await loadChangelog(packageName)) ?? formatChangelogHead(manifest.name);
  const changes = findUnreleasedChanges({
    changelog: changelog,
    mergedPullRequests: pullRequestsLoad.mergedPullRequests,
    packageName: packageName,
    version: manifest.version,
    crateName: manifest.name,
  });
  const section = formatChangelogSection({
    version: manifest.version,
    changes: changes,
    crateName: manifest.name,
  });

  // Exit 1 means that a line is left to write by hand, also after the section was written.
  if (!hasChangelogSection(changelog, manifest.version))
  {
    console.log(section);
    await saveChangelog(packageName, insertChangelogSection(changelog, section));
  }
  else if (changes.entries.length > 0)
  {
    console.log(section);
    console.log('');
    console.log(
      `${changelogPath} already holds the section of ${manifest.version}, so nothing was written. Above stand the lines it does not hold yet: put each into that section by hand, in place of a line that already names one of its pull requests where the section holds such a line.`,
    );
    process.exitCode = 1;
  }
  else if (changes.pullRequestsToWriteByHand.length === 0)
  {
    console.log(
      `${changelogPath} holds the section of ${manifest.version} and names every merged pull request of the package the changelog reads, so nothing was written.`,
    );
  }

  for (const pullRequest of changes.pullRequestsToWriteByHand)
  {
    console.log('');
    console.log(formatHandwritingRequest(pullRequest, manifest.version));
    process.exitCode = 1;
  }
};

await writeChangelog();
