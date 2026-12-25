// What the scripts share that judge the files of the checkout they stand in: its root, how they read its files and the
// code in them, and how they tell the faults.
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const root = join(import.meta.dirname, '..');

// A comment or a literal of a text or of a character, whichever starts first, since each can hold the start of the
// other. A lifetime such as 'a has no second quote behind its first letter, so it is none.
const commentOrLiteralPattern =
  /\/\/.*|\/\*[\s\S]*?\*\/|\b[bc]?r(#*)"[\s\S]*?"\1|"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\\n]|\\.[^'\n]*)'/gu;

// The code of a module alone: without its comments, and with each literal emptied.
export const toBareCode = (text) =>
  text.replaceAll(commentOrLiteralPattern, (match) => (match.startsWith('/') ? ' ' : '""'));

// Each file below the root that one of the patterns names, in the order of the paths.
export const readFiles = (patterns) =>
  globSync(patterns, { cwd: root })
    .sort()
    .map((file) => ({ file, text: readFileSync(join(root, file), 'utf8') }));

// Prints each fault on the standard error. The process then ends with 1 where there is one, and else with 0.
export const reportFaults = (faults) =>
{
  for (const fault of faults)
  {
    console.error(fault);
  }

  if (faults.length > 0)
  {
    process.exitCode = 1;
  }
};
