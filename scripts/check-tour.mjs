// Holds examples/tour to the project that `rattlevel new tour` writes with the first answer to each question, which the
// guide in packages/rattlevel/README.md goes on from:
//
//   node scripts/check-tour.mjs <rattlevel> [--write]
//
// <rattlevel> is the path of the program. A file that nothing below names is the same byte for byte, and --write first
// writes these into the tour. A file that the guide adds to holds each line of the new one, in the same order, with its
// own lines between them. The manifest has the same keys with the same values, but for a description and a license of
// its own, and depends at least on the packages of the new one, wherever it takes them from.
//
// It does not see what a starter only drops: a line of a file that the guide adds to, a dependency, or a whole file.
// The tour keeps it then, as it keeps what the guide adds. Exit 0 is a pass.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { listFiles, readArguments, reportFaults, root } from './root-check.mjs';

const tour = 'examples/tour';
const writeOption = '--write';

// Each file that the guide adds lines to, with the lines that it replaces, by their text.
const replacedLines = {
  '.env.example': [],
  'src/checks.rt': ['use rattlebell__rattlevel::testing::Client;'],
  'src/main.rt': [],
  'src/migrations.rt': ['    vec![', '    ]'],
  'src/pages.rt': [],
  'src/routes.rt': ['use crate::pages::show_home;'],
};

const manifestFile = 'rattlebell.json';

// The keys of the manifest that are not compared by their values: the first two are the tour's own, and the
// dependencies are compared by their names.
const uncomparedKeys = ['description', 'license', 'dependencies'];

// No commit holds a key, and the reader of the guide makes the first page their own.
const uncomparedFiles = ['.env', 'views/home.html'];

// The text of each file of a new project by its path.
const readNewProject = (rattlevel) =>
{
  const folder = mkdtempSync(join(tmpdir(), 'rattlevel-tour-'));

  try
  {
    const answers = ['--frontend', 'templates', '--styles', 'plain', '--database', 'sqlite'];

    execFileSync(rattlevel, ['new', 'tour', ...answers], {
      cwd: folder,
      stdio: ['ignore', 'ignore', 'inherit'],
    });

    const project = join(folder, 'tour');

    return new Map(listFiles(project).map((file) => [file, readFileSync(join(project, file), 'utf8')]));
  }
  finally
  {
    rmSync(folder, { recursive: true, force: true });
  }
};

const namedFiles = [...Object.keys(replacedLines), manifestFile, ...uncomparedFiles];

const writeUntouchedFiles = (newTexts) =>
{
  for (const [file, text] of [...newTexts].filter(([file]) => !namedFiles.includes(file)))
  {
    const path = join(root, tour, file);

    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
};

const writeCommand = `so run node scripts/check-tour.mjs <rattlevel> ${writeOption}`;
const followRequest = 'so the tour has to follow, and with it the block of the guide in packages/rattlevel/README.md';
const manifestRequest = 'so the tour has to follow by hand';

const quoteLine = (line) => (line === '' ? 'an empty line' : `the line "${line}"`);

const describeDifference = (newText, tourText) =>
{
  if (tourText.startsWith(newText))
  {
    return `goes on behind line ${newText.replace(/\n$/u, '').split('\n').length}, where a new project ends`;
  }

  const newLines = newText.split('\n');
  const tourLines = tourText.split('\n');
  const index = newLines.findIndex((line, lineIndex) => line !== tourLines[lineIndex]);

  return `lacks ${quoteLine(newLines[index])} of a new project at line ${index + 1}`;
};

const findUntouchedFaults = (file, newText, tourText) =>
  tourText === newText ? [] : [`${tour}/${file}: ${describeDifference(newText, tourText)}, ${writeCommand}`];

// The lines without the first one that equals each of the replaced.
const removeReplacedLines = (lines, replaced) =>
  replaced.reduce((kept, line) => (kept.includes(line) ? kept.toSpliced(kept.indexOf(line), 1) : kept), lines);

// The first line that does not follow the ones before it, whatever stands between them.
const findLackingLine = (dueLines, lines) =>
{
  let next = 0;

  return dueLines.find((dueLine) =>
  {
    const index = lines.indexOf(dueLine, next);

    next = index + 1;

    return index === -1;
  });
};

const findExtendedFaults = (file, newText, tourText) =>
{
  const newLines = newText.split('\n');
  const goneLines = replacedLines[file].filter((line) => !newLines.includes(line));
  const lackingLine = findLackingLine(removeReplacedLines(newLines, replacedLines[file]), tourText.split('\n'));

  return [
    ...goneLines.map((line) =>
      `${tour}/${file}: a new project has no longer ${quoteLine(line)}, which scripts/check-tour.mjs names as ` +
      `replaced, ${followRequest}`),
    ...(lackingLine === undefined
      ? []
      : [`${tour}/${file}: lacks ${quoteLine(lackingLine)} of a new project at its place, ${followRequest}`]),
  ];
};

const formatValue = (value) => (value === undefined ? 'missing' : JSON.stringify(value));

const findManifestFaults = (file, newText, tourText) =>
{
  const newManifest = JSON.parse(newText);
  const tourManifest = JSON.parse(tourText);
  const differentKeys = Object.keys({ ...newManifest, ...tourManifest })
    .filter((key) => !uncomparedKeys.includes(key))
    .filter((key) => !isDeepStrictEqual(newManifest[key], tourManifest[key]));
  const lackingPackages = Object.keys(newManifest.dependencies)
    .filter((name) => !Object.hasOwn(tourManifest.dependencies, name));

  return [
    ...differentKeys.map((key) =>
      `${tour}/${file}: "${key}" is ${formatValue(tourManifest[key])}, and in a new project ` +
      `${formatValue(newManifest[key])}, ${manifestRequest}`),
    ...lackingPackages.map((name) =>
      `${tour}/${file}: lacks the dependency "${name}" of a new project, ${manifestRequest}`),
  ];
};

// How a file of the tour is compared, and what mends one that is missing.
const chooseComparison = (file) =>
{
  if (file === manifestFile)
  {
    return { findFaults: findManifestFaults, remedy: manifestRequest };
  }

  return Object.hasOwn(replacedLines, file)
    ? { findFaults: findExtendedFaults, remedy: followRequest }
    : { findFaults: findUntouchedFaults, remedy: writeCommand };
};

const findFileFaults = ([file, newText]) =>
{
  if (uncomparedFiles.includes(file))
  {
    return [];
  }

  const path = join(root, tour, file);
  const { findFaults, remedy } = chooseComparison(file);

  return existsSync(path)
    ? findFaults(file, newText, readFileSync(path, 'utf8'))
    : [`${tour}/${file}: is missing, and a new project has it, ${remedy}`];
};

// A name above of a file which a new project has no longer.
const findUnknownFileFaults = (newTexts) =>
  namedFiles
    .filter((file) => !newTexts.has(file))
    .map((file) =>
      `${tour}/${file}: a new project has no longer this file, which scripts/check-tour.mjs names, ${followRequest}`);

const { paths: [rattlevel], givenOptions } = readArguments(['rattlevel'], [writeOption]);
const newTexts = readNewProject(rattlevel);

if (givenOptions.includes(writeOption))
{
  writeUntouchedFiles(newTexts);
}

reportFaults([...findUnknownFileFaults(newTexts), ...[...newTexts].flatMap(findFileFaults)]);
