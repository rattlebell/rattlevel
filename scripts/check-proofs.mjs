// Holds the .antt files of every package to the section "Contracts and proofs" of CONTRIBUTING.md, as far as their text
// shows it, within a second. Whether each goal is proven says `bell check` alone, which scripts/check-verified-build.sh
// runs, and which refuses an axiom too.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  hasOwnProofFiles,
  listFolders,
  listGitFiles,
  readFiles,
  readProofFiles,
  reportFaults,
  root,
  toBareProof,
} from './root-check.mjs';

// The keyword stands as a word of its own, since a name can hold it.
const axiomPattern = /(?<!\S)axiom(?!\S)|(?<![\w.])Prim\.Axiom\b/u;

const exportedNames = String.raw`[^\s,]+(?: as [^\s,]+)?(?:, [^\s,]+(?: as [^\s,]+)?)*`;

// The lines of a file that is a list: the two of the head of a module, and one export each. The groups hold what a line
// names, each with its keyword, so that a module and what comes from it are two things.
const listLinePatterns = [
  /^(from RattleGenerated\.Prelude use ThisTarget)$/u,
  /^mod \w+ (⦃this_target : ThisTarget⦄ where)$/u,
  /^(?:pub )?(mod \w+)$/u,
  /^pub (use \S+)(?: (as \w+))?$/u,
  new RegExp(String.raw`^pub (from \S+) use (?:\*|${exportedNames})$`, 'u'),
];

// A line that gives on a default tactic for the whole package. That of one module, `array-default_tactic`, is another.
const defaultTacticPattern = /^pub from .* default_tactic(?:,|$)/u;

// A path to the code of a package, with the name of that package. The declarations are none, since a package needs them
// for the members of its own traits.
const codePathPattern = /(?<![\w.])Rattle\.rattlebell__(\w+)\.crate(?![\w-])(?!\.declarations(?![\w-]))[^\s(){},]*/gu;

// The files whose lines git takes from both sides of a merge, which loses nothing only where each line stands alone.
// `git ls-files` can find them by the driver too, but passes over a folder that is all new, such as the first specs of
// a package.
const readListFiles = () =>
{
  const files = listGitFiles(root);
  const output = execFileSync('git', ['check-attr', '-z', '--stdin', 'merge'], {
    cwd: root,
    encoding: 'utf8',
    input: files.join('\0'),
  });
  // For each file its path, the name of the attribute, and the value.
  const fields = output.split('\0');

  return readFiles(files.filter((file, i) => fields[3 * i + 2] === 'union'));
};

const toBareLines = (text) =>
  toBareProof(text)
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line !== '');

// What the line of a list names, or undefined for a line that belongs in no list.
const findNamedParts = (line) =>
  listLinePatterns
    .map((pattern) => pattern.exec(line))
    .find((match) => match !== null)
    ?.slice(1)
    .filter((part) => part !== undefined);

const judgeListFile = ({ file, text }) =>
{
  const lines = toBareLines(text);
  const strayLines = lines.filter((line) => findNamedParts(line) === undefined);
  const namedParts = lines.flatMap((line) => findNamedParts(line) ?? []);
  const repeatedParts = [...new Set(namedParts.filter((part, i) => namedParts.indexOf(part) !== i))];

  return [
    ...strayLines.map(
      (line) => `${file}: holds "${line}", and git merges the file as a list of exports, each whole in one line`,
    ),
    ...repeatedParts.map(
      (part) => `${file}: holds "${part}" in more than one line, as a merge of two branches can leave it: keep one`,
    ),
  ];
};

const judgeTacticFile = (packageName, rootText) =>
{
  const file = `packages/${packageName}/proofs/Lib.antt`;
  const text = readProofFiles(packageName).find((proofFile) => proofFile.file === file)?.text;

  if (text === undefined)
  {
    return [`${file}: is missing, and every package carries it`];
  }

  if (!hasOwnProofFiles(packageName))
  {
    return text === rootText
      ? []
      : [`${file}: differs from the root proofs/Lib.antt, but no .antt file stands beside it that would need that`];
  }

  const tacticCount = toBareLines(text).filter((line) => defaultTacticPattern.test(line)).length;

  return tacticCount === 1 ? [] : [`${file}: gives on ${tacticCount} default tactics, and not one`];
};

const judgeAxioms = (packageName) =>
  readProofFiles(packageName)
    .filter(({ text }) => axiomPattern.test(toBareProof(text)))
    .map(({ file }) => `${file}: takes an axiom, which no proof here does`);

// A spec that names the code it speaks of holds whatever that code does, and bell accepts it.
const judgeSpecs = (packageName) =>
  readFiles(`packages/${packageName}/specs/**/*.antt`).flatMap(({ file, text }) =>
    [...toBareProof(text).matchAll(codePathPattern)]
      .filter(([, namedPackage]) => namedPackage === packageName)
      .map(([path]) => `${file}: names ${path}, and a spec stands apart from the code of its package`),
  );

const findProofFaults = () =>
{
  const rootText = readFileSync(join(root, 'proofs', 'Lib.antt'), 'utf8');
  const packageNames = listFolders(join(root, 'packages'));

  return [
    ...packageNames.flatMap((packageName) => judgeTacticFile(packageName, rootText)),
    ...readListFiles().flatMap(judgeListFile),
    ...packageNames.flatMap(judgeAxioms),
    ...packageNames.flatMap(judgeSpecs),
  ];
};

reportFaults(findProofFaults());
