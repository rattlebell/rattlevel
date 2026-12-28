// What the .mjs scripts of this folder share: the root of the checkout they stand in, how they read its files, the code
// of a module, and the paths in it, how they run bell and what it built, and how they tell the faults.
import { spawnSync } from 'node:child_process';
import { globSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const root = join(import.meta.dirname, '..');

// Runs a program in the folder, such as bell. A relative path of the program leads from the folder of the caller. One
// that does not start is an error.
export const runProgram = (programPath, folder, programArguments) =>
{
  const { error, status, stdout, stderr } = spawnSync(resolve(programPath), programArguments, {
    cwd: folder,
    encoding: 'utf8',
  });

  if (error)
  {
    throw error;
  }

  return { status, stdout, stderr };
};

// What bell answers in the folder: `result` behind a true `ok`, and `error`, a code and a message, behind a false one.
export const askBell = (bellPath, folder, bellArguments) =>
{
  const { stdout, stderr } = runProgram(bellPath, folder, [...bellArguments, '--json']);

  try
  {
    return JSON.parse(stdout);
  }
  catch (e)
  {
    throw new Error(`bell ${bellArguments.join(' ')} ended without an answer: ${stdout}${stderr}`, { cause: e });
  }
};

// A path below `crate`. A `$crate::` path of a macro is left out: it is read where the macro is expanded, which no scan
// here follows.
const cratePathPattern = /(?<!\$)\bcrate::((?:\w+::)+(?:\w+|\*)?|\w+|\*)/gu;

// The forms of a use line with braces that name several modules: a group at its top, or a group that holds a path.
// findCratePaths misses what such a group names.
export const bracedSeveralPattern = /\buse crate::(?:\{|[\w:]*\{[^}]*::)/u;

// The two starts of a path that name no module file, and that findCratePaths misses: that of the parent, and the crate
// under another name.
export const unreadStartPattern = /\bsuper::|(?<=\buse )crate(?= as\b)/u;

// The paths below `crate` that the text of a module names, without that start: `r::{a, B}` gives `r::`.
export const findCratePaths = (text) => [...text.matchAll(cratePathPattern)].map((match) => match[1]);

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
