import { hasSummaryMarkup, parsePullRequestTitle } from './pull-request-title.mjs';

// A breaking title goes to this group, whatever its type.
const breakingGroup = { name: 'breaking', heading: 'Breaking changes' };

// The group of the one line of a first release too.
const featuresGroup = { name: 'features', heading: 'Features', type: 'feat' };

// The groups in the order a section lists them. A type no group names gives no entry.
const changelogGroups = [
  breakingGroup,
  featuresGroup,
  { name: 'performance', heading: 'Performance', type: 'perf' },
  { name: 'fixes', heading: 'Fixes', type: 'fix' },
];

const SECTION_HEADING_PREFIX = '## ';

// Under log.showSignature git would print the answer of gpg before the subject of a signed merge, whatever the format.
export const buildMergeLogArguments = (revision) =>
{
  return ['log', '-z', '--first-parent', '--merges', '--no-show-signature', '--format=%s%n%b', revision];
};

const mergeSubjectPattern = /^Merge pull request #(?<number>[0-9]+) from \S+$/u;

// How a line of a section names its pull requests, as the parenthesis that ends it, with a list where one line takes
// up several pull requests, such as (#12, #14): formatNamedNumbers writes it, and so may a releaser, and the pattern
// reads it.
const namedNumbersPattern = /\((?<numbers>#[0-9]+(?:, #[0-9]+)*)\)$/u;

// Starts with the blank that parts it from the summary; empty for a line that names no pull request.
const formatNamedNumbers = (pullRequestNumbers) =>
{
  if (pullRequestNumbers.length === 0)
  {
    return '';
  }

  return ` (${pullRequestNumbers.map((pullRequestNumber) => `#${pullRequestNumber}`).join(', ')})`;
};

// GitHub writes the title of a pull request as the first line of the body of its merge commit.
const parseMergeCommit = (commit) =>
{
  const lines = commit.split('\n');
  const numberText = mergeSubjectPattern.exec(lines[0])?.groups.number;
  const title = lines[1];

  if (numberText === undefined || title === undefined || title === '')
  {
    return null;
  }

  return { number: Number(numberText), title: title };
};

// mergeLog is the output of git with the arguments of buildMergeLogArguments.
export const parseMergeLog = (mergeLog) =>
{
  return mergeLog.split('\0').flatMap((commit) =>
  {
    const mergedPullRequest = parseMergeCommit(commit);

    return mergedPullRequest === null ? [] : [mergedPullRequest];
  });
};

// A #<number> outside the parenthesis that ends a line names none, so a pull request that only a summary mentions
// still gets its own entry.
export const findNamedPullRequestNumbers = (changelog) =>
{
  const numbers = changelog.split('\n').flatMap((line) =>
  {
    const numbersText = namedNumbersPattern.exec(line)?.groups.numbers ?? '';

    return Array.from(numbersText.matchAll(/[0-9]+/gu), (match) => Number(match[0]));
  });

  return new Set(numbers);
};

const findChangelogGroup = (title) =>
{
  if (title.isBreaking)
  {
    return breakingGroup.name;
  }

  return changelogGroups.find((group) => group.type === title.type)?.name ?? null;
};

// Why a releaser writes the line of a pull request by hand, null where its summary is the line. A script cannot tell
// whether a release already shipped what a revert takes back, so no summary of a revert is its line.
const findHandwritingReason = (title) =>
{
  if (title.type === 'revert')
  {
    return 'revert';
  }

  return hasSummaryMarkup(title.summary) ? 'summary-markup' : null;
};

// The merged pull requests of the package whose title falls into a group or is a revert. The group is null for a
// revert that is not breaking.
const findPackageChanges = (mergedPullRequests, packageName) =>
{
  return mergedPullRequests.flatMap((mergedPullRequest) =>
  {
    const parse = parsePullRequestTitle(mergedPullRequest.title);

    if (!parse.isAccepted || parse.title.scope !== packageName)
    {
      return [];
    }

    const group = findChangelogGroup(parse.title);
    const handwritingReason = findHandwritingReason(parse.title);

    if (group === null && handwritingReason !== 'revert')
    {
      return [];
    }

    return [
      {
        pullRequest: mergedPullRequest,
        summary: parse.title.summary,
        group: group,
        handwritingReason: handwritingReason,
      },
    ];
  });
};

// Only a summary with a mark has a group to name: where the line of a revert stands is for the releaser to judge.
const buildPullRequestToWriteByHand = (packageChange) =>
{
  if (packageChange.handwritingReason === 'revert')
  {
    return { ...packageChange.pullRequest, reason: 'revert' };
  }

  return { ...packageChange.pullRequest, reason: packageChange.handwritingReason, group: packageChange.group };
};

const findLaterReleaseChanges = (unreleasedChanges) =>
{
  return {
    entries: unreleasedChanges
      .filter((packageChange) => packageChange.handwritingReason === null)
      .map((packageChange) => ({
        group: packageChange.group,
        summary: packageChange.summary,
        pullRequestNumbers: [packageChange.pullRequest.number],
      })),
    pullRequestsToWriteByHand: unreleasedChanges
      .filter((packageChange) => packageChange.handwritingReason !== null)
      .map(buildPullRequestToWriteByHand),
  };
};

// No user had what a pull request before the first release changed on its own, so the first release tells one line
// that names every pull request of the package, and takes no summary, whatever marks it holds. The line is unreleased
// until the section of the version names each of them.
const findFirstReleaseChanges = (params) =>
{
  const pullRequestNumbers = params.packageChanges
    .map((packageChange) => packageChange.pullRequest.number)
    .toSorted((left, right) => left - right);
  const released = hasChangelogSection(params.changelog, params.version) && params.unreleasedChanges.length === 0;

  if (released)
  {
    return { entries: [], pullRequestsToWriteByHand: [] };
  }

  const entry = {
    group: featuresGroup.name,
    summary: `add the package ${params.crateName}`,
    pullRequestNumbers: pullRequestNumbers,
  };

  return { entries: [entry], pullRequestsToWriteByHand: [] };
};

// A release is the first of its package while the changelog holds no section of another version.
const isFirstRelease = (changelog, version) =>
{
  return changelog
    .split('\n')
    .filter((line) => line.startsWith(SECTION_HEADING_PREFIX))
    .every((line) => isSectionHeadingOf(line, version));
};

// The changes of the release of the version that the changelog does not name yet: its entries, and the pull requests
// whose line a releaser writes by hand, which only a later release has.
export const findUnreleasedChanges = (params) =>
{
  const packageChanges = findPackageChanges(params.mergedPullRequests, params.packageName);
  const namedNumbers = findNamedPullRequestNumbers(params.changelog);
  const unreleasedChanges = packageChanges.filter(
    (packageChange) => !namedNumbers.has(packageChange.pullRequest.number),
  );

  if (isFirstRelease(params.changelog, params.version))
  {
    return findFirstReleaseChanges({
      packageChanges: packageChanges,
      unreleasedChanges: unreleasedChanges,
      changelog: params.changelog,
      version: params.version,
      crateName: params.crateName,
    });
  }

  return findLaterReleaseChanges(unreleasedChanges);
};

// The numbers alone of what findUnreleasedChanges gives, in rising order. The one line of a first release names every
// pull request of the package, so those the changelog names already are left out here.
export const findUnnamedPullRequestNumbers = (params) =>
{
  const changes = findUnreleasedChanges(params);
  const namedNumbers = findNamedPullRequestNumbers(params.changelog);

  return [
    ...changes.entries.flatMap((entry) => entry.pullRequestNumbers),
    ...changes.pullRequestsToWriteByHand.map((pullRequest) => pullRequest.number),
  ]
    .filter((pullRequestNumber) => !namedNumbers.has(pullRequestNumber))
    .toSorted((left, right) => left - right);
};

// The text of a changelog that holds no section yet.
export const formatChangelogHead = (crateName) =>
{
  return [
    '# Changelog',
    '',
    `What changed for a user of \`${crateName}\` in each release, the newest first.`,
    '',
  ].join('\n');
};

const formatSectionHeading = (version) =>
{
  return `${SECTION_HEADING_PREFIX}${version}`;
};

export const formatGroupHeading = (groupName) =>
{
  return `### ${changelogGroups.find((group) => group.name === groupName).heading}`;
};

// changes is what findUnreleasedChanges gives. A section whose changes are all to write by hand is its heading
// alone, which the releaser fills. Ends without a line break.
export const formatChangelogSection = (params) =>
{
  const heading = formatSectionHeading(params.version);

  if (params.changes.entries.length === 0 && params.changes.pullRequestsToWriteByHand.length === 0)
  {
    return [heading, `No change that a user of \`${params.crateName}\` notices.`].join('\n\n');
  }

  const groupBlocks = changelogGroups.flatMap((group) =>
  {
    const lines = params.changes.entries
      .filter((entry) => entry.group === group.name)
      .map((entry) => `- ${entry.summary}${formatNamedNumbers(entry.pullRequestNumbers)}`);

    return lines.length === 0 ? [] : [formatGroupHeading(group.name), lines.join('\n')];
  });

  return [heading, ...groupBlocks].join('\n\n');
};

// A heading may go on after its version, such as with the date a releaser adds by hand.
const isSectionHeadingOf = (line, version) =>
{
  const heading = formatSectionHeading(version);

  return line === heading || line.startsWith(`${heading} `);
};

export const hasChangelogSection = (changelog, version) =>
{
  return changelog.split('\n').some((line) => isSectionHeadingOf(line, version));
};

// The newest section stands first: before the first section the changelog holds, else at its end.
export const insertChangelogSection = (changelog, section) =>
{
  const lines = changelog.split('\n');
  const firstSectionIndex = lines.findIndex((line) => line.startsWith(SECTION_HEADING_PREFIX));

  if (firstSectionIndex === -1)
  {
    return [changelog.trimEnd(), '', section, ''].join('\n');
  }

  return [...lines.slice(0, firstSectionIndex), section, '', ...lines.slice(firstSectionIndex)].join('\n');
};
