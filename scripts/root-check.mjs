// What the .mjs scripts of this folder share: the root of the checkout they stand in, how they read their arguments, its
// files, the code of a module, and the paths in it, how they run bell and what it built, and how they tell the faults.
import { spawnSync } from 'node:child_process';
import { globSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';

export const root = join(import.meta.dirname, '..');

// The arguments of the script: a path for each of these names, and which of the options the caller gives, such as
// `--write`. A program runs in a folder of its own, where a relative path of the caller would lead elsewhere, so each
// path is absolute.
export const readArguments = (names, options) =>
{
  const words = process.argv.slice(2);
  const paths = words.filter((word) => !options.includes(word));

  if (paths.length !== names.length || paths.some((path) => path.startsWith('--')))
  {
    const usage = [
      basename(process.argv[1]),
      ...names.map((name) => `<${name}>`),
      ...options.map((option) => `[${option}]`),
    ].join(' ');

    throw new Error(`usage: node scripts/${usage}`);
  }

  return {
    paths: paths.map((path) => resolve(path)),
    givenOptions: options.filter((option) => words.includes(option)),
  };
};

export const readPathArguments = (...names) => readArguments(names, []).paths;

// Runs a program in the folder, such as bell. One that does not start is an error.
export const runProgram = (programPath, folder, programArguments) =>
{
  const options = { cwd: folder, encoding: 'utf8' };
  const { error, status, stdout, stderr } = spawnSync(programPath, programArguments, options);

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

// Whether this version of the crate is out. A registry that gives no answer is an error.
export const isPublished = (bellPath, { name, version }) =>
{
  const answer = askBell(bellPath, root, ['info', name]);

  if (answer.ok)
  {
    return answer.result.document.versions.some((published) => published.version === version);
  }

  if (answer.error.code === 'not-found')
  {
    return false;
  }

  throw new Error(`bell info ${name}: ${answer.error.message}`);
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
const codeNoisePattern =
  /(?<comment>\/\/.*|\/\*[\s\S]*?\*\/)|\b[bc]?r(#*)"[\s\S]*?"\2|"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\\n]|\\.[^'\n]*)'/gu;

// The same of a proof. A name such as `to_ℕ--` can end with two hyphens, so they start a comment only as a new word.
const proofNoisePattern = /(?<comment>(?<!\S)--.*|\{-[\s\S]*?-\})|"(?:[^"\\]|\\[\s\S])*"/gu;

const clearNoise = (text, noisePattern) =>
  text.replaceAll(noisePattern, (...match) => (match.at(-1).comment === undefined ? '""' : ' '));

// The code of a module alone: without its comments, and with each literal emptied.
export const toBareCode = (text) => clearNoise(text, codeNoisePattern);

// The same of an .antt file.
export const toBareProof = (text) => clearNoise(text, proofNoisePattern);

// Each file below the root that one of the patterns names, in the order of the paths.
export const readFiles = (patterns) =>
  globSync(patterns, { cwd: root })
    .sort()
    .map((file) => ({ file, text: readFileSync(join(root, file), 'utf8') }));

// The words of the contracts of a package, the laws that follow from them, and its proofs.
export const readProofFiles = (packageName) =>
  readFiles(['specs', 'lemmas', 'proofs'].map((folder) => `packages/${packageName}/${folder}/**/*.antt`));

// Whether the package has such a file of its own. One without holds proofs/Lib.antt alone, the copy of the root.
export const statesContracts = (packageName) =>
  readProofFiles(packageName).some(({ file }) => file !== `packages/${packageName}/proofs/Lib.antt`);

// The path of each file at any depth of the folder, below it and in order, also of one whose name starts with a dot.
export const listFiles = (folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)))
    .sort();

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
