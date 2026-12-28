// Holds examples/tour to the project that `rattlevel new tour --database sqlite` writes, which the guide in
// packages/rattlevel/README.md goes on from:
//
//   node scripts/check-tour.mjs <rattlevel> [--write]
//
// <rattlevel> is the path of the program. A file that no list below names is the same byte for byte, and --write first
// writes these into the tour. A file that the guide adds to holds each line of the new one, in the same order, with its
// own lines between them.
//
// It does not see what a starter only drops: a line of a file that the guide adds to, or a whole file. The tour keeps
// it then, as it keeps what the guide adds. Exit 0 is a pass.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

import { readArguments, reportFaults, root } from './root-check.mjs';

const tour = 'examples/tour';
const writeOption = '--write';

// Each file that the guide adds lines to, with the lines that it replaces, by their text.
const replacedLines = {
  'src/checks.rt': ['use rattlebell__rattlevel::testing::Client;'],
  'src/main.rt': [],
  'src/migrations.rt': ['    vec![', '    ]'],
  'src/pages.rt': [],
  'src/routes.rt': [
    'use rattlebell__rattlevel::auth::{Csrf, Sessions};',
    'use crate::pages::show_home;',
  ],
};

// The page that the reader makes their own, which the guide replaces as a whole.
const replacedFiles = ['views/home.html'];

// The tour takes its packages by their paths and has a description of its own, and no commit holds a key.
const uncomparedFiles = ['.env', 'rattlebell.json'];

const listFiles = (folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)))
    .sort();

// The text of each file of a new project by its path.
const readNewProject = (rattlevel) =>
{
  const folder = mkdtempSync(join(tmpdir(), 'rattlevel-tour-'));

  try
  {
    execFileSync(rattlevel, ['new', 'tour', '--database', 'sqlite'], {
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

const isUntouched = (file) =>
  !Object.hasOwn(replacedLines, file) && !replacedFiles.includes(file) && !uncomparedFiles.includes(file);

const writeUntouchedFiles = (newTexts) =>
{
  for (const [file, text] of [...newTexts].filter(([file]) => isUntouched(file)))
  {
    const path = join(root, tour, file);

    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
};

const writeCommand = `so run node scripts/check-tour.mjs <rattlevel> ${writeOption}`;
const followRequest = 'so the tour has to follow, and with it the block of the guide in packages/rattlevel/README.md';

const quoteLine = (line) => (line === '' ? 'an empty line' : `the line "${line}"`);

const findUntouchedFaults = (file, newText, tourText) =>
{
  if (tourText === newText)
  {
    return [];
  }

  const newLines = newText.split('\n');
  const tourLines = tourText.split('\n');
  const index = newLines.findIndex((line, lineIndex) => line !== tourLines[lineIndex]);
  const difference = index === -1
    ? `goes on behind line ${newLines.length}, where a new project ends`
    : `lacks ${quoteLine(newLines[index])} of a new project at line ${index + 1}`;

  return [`${tour}/${file}: ${difference}, ${writeCommand}`];
};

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

const findFileFaults = ([file, newText]) =>
{
  const path = join(root, tour, file);

  if (uncomparedFiles.includes(file))
  {
    return [];
  }

  if (!existsSync(path))
  {
    const remedy = isUntouched(file) ? writeCommand : followRequest;

    return [`${tour}/${file}: is missing, and a new project has it, ${remedy}`];
  }

  if (replacedFiles.includes(file))
  {
    return [];
  }

  const findFaults = isUntouched(file) ? findUntouchedFaults : findExtendedFaults;

  return findFaults(file, newText, readFileSync(path, 'utf8'));
};

// A list above that names a file which a new project has no longer.
const findUnknownFileFaults = (newTexts) =>
  [...Object.keys(replacedLines), ...replacedFiles, ...uncomparedFiles]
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
