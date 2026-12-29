import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { readFiles, reportFaults, root } from './root-check.mjs';

const readmeFile = 'packages/rattlevel/README.md';
// The files of a new project, in which the guide has its own name in the place of the placeholder.
const startersFolder = 'packages/rattlevel/bins/rattlevel/starters/';
const placeholder = 'app_name';
const guideProject = 'club';

// The languages whose blocks are held to a source, each with the files that count as one. A block of another language
// is left out.
const languages = {
  rust: {
    sourcePatterns: ['examples/tour/src/**/*.rt', 'tests/src/rattlevel.rt', `${startersFolder}**/*.rt`],
    fault: 'this code stands in no source of examples/tour/src, tests/src/rattlevel.rt, or the starters of a new ' +
      'project, so nothing compiles it',
  },
  html: {
    sourcePatterns: ['examples/tour/views/**/*.html'],
    fault: 'this code stands in no template of examples/tour/views, so nothing renders it',
  },
};

// A block with its language, and with the spaces before its fence, as one within a list has them.
const blockPattern = /^( *)```(\w+)\n([\s\S]*?)^\1```$/gmu;

const countIndent = (line) => line.length - line.trimStart().length;

// The lines without the spaces that all of them start with, and without the ones that end them. An empty line counts
// for no indent.
const dedent = (lines) =>
{
  const indents = lines.filter((line) => line.trim() !== '').map(countIndent);
  const indent = Math.min(...indents, Number.MAX_SAFE_INTEGER);

  return lines.map((line) => line.slice(indent).trimEnd());
};

// Each block with the number of its first line of code.
const readBlocks = (readme) =>
  [...readme.matchAll(blockPattern)].map((match) => ({
    language: match[2],
    line: readme.slice(0, match.index).split('\n').length + 1,
    lines: dedent(match[3].split('\n').slice(0, -1)),
  }));

// The lines of each source, as the guide shows them.
const readSources = (patterns) =>
  readFiles(patterns)
    .map(({ file, text }) => (file.startsWith(startersFolder) ? text.replaceAll(placeholder, guideProject) : text))
    .map((text) => text.split('\n'));

const standsIn = (blockLines, sourceLines) =>
  sourceLines.some((_, start) =>
  {
    const window = sourceLines.slice(start, start + blockLines.length);

    return window.length === blockLines.length && dedent(window).every((line, index) => line === blockLines[index]);
  });

const blocks = readBlocks(readFileSync(join(root, readmeFile), 'utf8'));

const findLanguageFaults = ([language, { sourcePatterns, fault }]) =>
{
  const sources = readSources(sourcePatterns);

  return blocks
    .filter((block) => block.language === language)
    .filter(({ lines }) => !sources.some((sourceLines) => standsIn(lines, sourceLines)))
    .map(({ line }) => `${readmeFile}:${line}: ${fault}`);
};

reportFaults(Object.entries(languages).flatMap(findLanguageFaults));
