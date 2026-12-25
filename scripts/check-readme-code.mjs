import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const readmeFile = 'packages/rattlevel/README.md';
const sourcePatterns = ['examples/tour/src/**/*.rt', 'tests/src/rattlevel.rt', 'tests/src/rattlevel/**/*.rt'];

// A block of the language rust, with the spaces before its fence, as one within a list has them.
const blockPattern = /^( *)```rust\n([\s\S]*?)^\1```$/gmu;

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
    line: readme.slice(0, match.index).split('\n').length + 1,
    lines: dedent(match[2].split('\n').slice(0, -1)),
  }));

const standsIn = (blockLines, sourceLines) =>
  sourceLines.some((_, start) =>
  {
    const window = sourceLines.slice(start, start + blockLines.length);

    return window.length === blockLines.length && dedent(window).every((line, index) => line === blockLines[index]);
  });

const findReadmeFaults = (root) =>
{
  const sources = globSync(sourcePatterns, { cwd: root }).map((file) =>
    readFileSync(join(root, file), 'utf8').split('\n'),
  );
  const blocks = readBlocks(readFileSync(join(root, readmeFile), 'utf8'));

  return blocks
    .filter(({ lines }) => !sources.some((sourceLines) => standsIn(lines, sourceLines)))
    .map(
      ({ line }) =>
        `${readmeFile}:${line}: this code stands in no source of examples/tour/src or tests/src/rattlevel, ` +
        'so nothing compiles it',
    );
};

const checkReadmeCode = () =>
{
  if (process.argv.length !== 3)
  {
    console.error('check-readme-code.mjs: usage: node scripts/check-readme-code.mjs <root>, the root of the checkout');
    process.exitCode = 1;

    return;
  }

  const faults = findReadmeFaults(process.argv[2]);

  for (const fault of faults)
  {
    console.error(fault);
  }

  if (faults.length > 0)
  {
    process.exitCode = 1;
  }
};

checkReadmeCode();
