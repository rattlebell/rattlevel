// What the .mjs scripts of this folder share: the root of the checkout they stand in, how they read their arguments,
// how they run bell and what it built, whether a version is out, the bare text of a module and of a proof, the paths in
// a module, the files and folders of the checkout and what git holds of them, the proof files of a package and whether
// it has any of its own, and how they tell the faults.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, globSync, readdirSync, readFileSync } from 'node:fs';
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

// The noise of a module: a comment, or a literal of a text or of a character, whichever starts first, since each can
// hold the start of the other. A lifetime such as 'a has no second quote behind its first letter, so it is none. Of a
// block comment `noisePattern` finds the start alone, and `blockEdgePattern` where one in it starts and where one ends.
const codeSyntax = {
  noisePattern: new RegExp(
    [
      String.raw`(?<comment>\/\/.*)`,
      String.raw`(?<block>\/\*)`,
      String.raw`\b[bc]?r(?<hashes>#*)"[\s\S]*?"\k<hashes>`,
      String.raw`"(?:[^"\\]|\\[\s\S])*"`,
      String.raw`'(?:[^'\\\n]|\\.[^'\n]*)'`,
    ].join('|'),
    'gu',
  ),
  blockEdgePattern: /(?<start>\/\*)|\*\//gu,
};

// The same of a proof. A name such as `to_ℕ--` or `]--` can end with two hyphens, so they start a comment only behind
// what ends a name. A literal ends on its own line.
const proofSyntax = {
  noisePattern: /(?<comment>(?<![^\s()}⦃⦄»,;"])--.*)|(?<block>\{-)|"(?:[^"\\\n]|\\.)*"/gu,
  blockEdgePattern: /(?<start>\{-)|-\}/gu,
};

// Where the block comment ends whose start ends at `position`. It can hold others, and one that nothing closes reaches
// to the end of the text.
const findBlockEnd = (text, position, blockEdgePattern) =>
{
  let depth = 1;

  for (const edge of text.slice(position).matchAll(blockEdgePattern))
  {
    depth += edge.groups.start === undefined ? -1 : 1;

    if (depth === 0)
    {
      return position + edge.index + edge[0].length;
    }
  }

  return text.length;
};

const clearNoise = (text, { noisePattern, blockEdgePattern }) =>
{
  // A copy, since the search moves the place that a pattern keeps.
  const pattern = new RegExp(noisePattern);
  const pieces = [];
  let position = 0;

  for (let noise = pattern.exec(text); noise !== null; noise = pattern.exec(text))
  {
    const { comment, block } = noise.groups;

    pieces.push(text.slice(position, noise.index), (comment ?? block) === undefined ? '""' : ' ');
    position = block === undefined ? pattern.lastIndex : findBlockEnd(text, pattern.lastIndex, blockEdgePattern);
    pattern.lastIndex = position;
  }

  return pieces.join('') + text.slice(position);
};

// The code of a module alone: without its comments, and with each literal emptied.
export const toBareCode = (text) => clearNoise(text, codeSyntax);

// The same of an .antt file.
export const toBareProof = (text) => clearNoise(text, proofSyntax);

// The path of each file at any depth of the folder that git holds or would add, below the folder and in order.
export const listGitFiles = (folder) =>
{
  const listArguments = ['ls-files', '-z', '--cached', '--others', '--exclude-standard'];
  const output = execFileSync('git', listArguments, { cwd: folder, encoding: 'utf8' });

  return (
    output
      .split('\0')
      // The index holds a deleted file until the deletion is staged. Behind the last path stands an empty one.
      .filter((path) => path !== '' && existsSync(join(folder, path)))
      .sort()
  );
};

// The names of the folders right below the folder, in order. One whose name starts with a dot belongs to a tool.
export const listFolders = (folder) =>
  readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort();

// Each file below the root that one of the patterns names, in the order of the paths.
export const readFiles = (patterns) =>
  globSync(patterns, { cwd: root })
    .sort()
    .map((file) => ({ file, text: readFileSync(join(root, file), 'utf8') }));

// The words of the contracts of a package, the laws that follow from them, and its proofs.
export const readProofFiles = (packageName) =>
  readFiles(['specs', 'lemmas', 'proofs'].map((folder) => `packages/${packageName}/${folder}/**/*.antt`));

// Whether the package has such a file of its own. One without holds proofs/Lib.antt alone, the copy of the root.
export const hasOwnProofFiles = (packageName) =>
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
