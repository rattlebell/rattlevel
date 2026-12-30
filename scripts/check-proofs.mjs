// Holds the .antt files of every package to the section "Contracts and proofs" of CONTRIBUTING.md, as far as their text
// shows it, within a second. Whether each goal is proven says `bell check` alone, which scripts/check-verified-build.sh
// runs, and which refuses an axiom too.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { readFiles, readProofFiles, reportFaults, root, statesContracts, toBareProof } from './root-check.mjs';

// The keyword stands as a word of its own, since a name can hold it.
const axiomPattern = /(?<!\S)axiom(?!\S)|(?<![\w.])Prim\.Axiom\b/u;

const exportedNames = String.raw`[^\s,]+(?: as [^\s,]+)?(?:, [^\s,]+(?: as [^\s,]+)?)*`;

// The lines of a file that is a list: the two of the head of a module, and one export each.
const listLinePatterns = [
  /^from RattleGenerated\.Prelude use ThisTarget$/u,
  /^mod \w+ ⦃this_target : ThisTarget⦄ where$/u,
  /^(?:pub )?mod \w+$/u,
  /^pub use \S+ as \w+$/u,
  new RegExp(String.raw`^pub from \S+ use (?:\*|${exportedNames})$`, 'u'),
];

// A line that gives on a default tactic for the whole package. That of one module, `array-default_tactic`, is another.
const defaultTacticPattern = /^pub from .* default_tactic(?:,|$)/gmu;

// The files whose lines git takes from both sides of a merge, which loses nothing only where each line stands alone.
const readListFiles = () =>
  readFiles(
    readFileSync(join(root, '.gitattributes'), 'utf8')
      .split('\n')
      .filter((line) => line.endsWith(' merge=union'))
      .map((line) => line.split(' ')[0]),
  );

const judgeListFile = ({ file, text }) =>
  toBareProof(text)
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line !== '' && !listLinePatterns.some((pattern) => pattern.test(line)))
    .map((line) => `${file}: holds "${line}", and git merges the file as a list of exports, each whole in one line`);

const judgeTacticFile = (packageName, rootText) =>
{
  const file = `packages/${packageName}/proofs/Lib.antt`;
  const text = readProofFiles(packageName).find((proofFile) => proofFile.file === file)?.text;

  if (text === undefined)
  {
    return [`${file}: is missing, and every package carries it`];
  }

  if (!statesContracts(packageName))
  {
    return text === rootText
      ? []
      : [`${file}: differs from the root proofs/Lib.antt, but no .antt file stands beside it that would need that`];
  }

  const tacticCount = [...toBareProof(text).matchAll(defaultTacticPattern)].length;

  return tacticCount === 1 ? [] : [`${file}: gives on ${tacticCount} default tactics, and not one`];
};

const judgeAxioms = (packageName) =>
  readProofFiles(packageName)
    .filter(({ text }) => axiomPattern.test(toBareProof(text)))
    .map(({ file }) => `${file}: takes an axiom, which no proof here does`);

const findProofFaults = () =>
{
  const rootText = readFileSync(join(root, 'proofs', 'Lib.antt'), 'utf8');
  const packageNames = readdirSync(join(root, 'packages'));

  return [
    ...packageNames.flatMap((packageName) => judgeTacticFile(packageName, rootText)),
    ...readListFiles().flatMap(judgeListFile),
    ...packageNames.flatMap(judgeAxioms),
  ];
};

reportFaults(findProofFaults());
