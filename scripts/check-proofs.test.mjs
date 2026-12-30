import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { runGit, runTestScript, withTestFiles } from './release/test-repository.mjs';
import { root } from './root-check.mjs';
import { buildJudge } from './test-root-check.mjs';

const head = 'from RattleGenerated.Prelude use ThisTarget\nmod proofs ⦃this_target : ThisTarget⦄ where\n';
const tactic = 'pub from Rattle.core.specs.Lemmas.Auto use auto as default_tactic\n';
const specsFile = 'packages/hex/specs/Lib.antt';
const proofsFile = 'packages/hex/proofs/Lib.antt';

// A checkout with url, a package without contracts, and hex, one with specs, a law, and proofs. Every test changes a
// part.
const checkoutFiles = {
  '.gitattributes': readFileSync(join(root, '.gitattributes'), 'utf8'),
  'proofs/Lib.antt': `${head}\n${tactic}`,
  'packages/url/proofs/Lib.antt': `${head}\n${tactic}`,
  [specsFile]: '-- The words.\npub mod Digit\npub use Rattle.rattlebell__hex.specs.Digit as digit\n',
  'packages/hex/specs/Digit.antt': 'abbrev pub base : ℕ\nbase = 16\n',
  'packages/hex/lemmas/Laws.antt': 'base_is : base ≡ 16\nbase_is = refl\n',
  [proofsFile]: `${head}\n${tactic}\npub mod Digit\npub from Digit use *\n`,
  'packages/hex/proofs/Digit.antt': 'pub ruleset digit-default_tactic = (auto, append-nil)\n',
};

const itJudges = buildJudge('check-proofs.mjs', checkoutFiles);

const buildLineFault = (file, line) =>
  `${file}: holds "${line}", and git merges the file as a list of exports, each whole in one line`;

const buildRepeatFault = (file, part) =>
  `${file}: holds "${part}" in more than one line, as a merge of two branches can leave it: keep one`;

const buildAxiomFault = (file) => `${file}: takes an axiom, which no proof here does`;

const buildCodeFault = (file, path) => `${file}: names ${path}, and a spec stands apart from the code of its package`;

describe('check-proofs.mjs', () =>
{
  itJudges('accepts a package without contracts, and one with specs, lemmas, and proofs', {}, []);

  itJudges(
    'accepts every form of an export, and comments beside them',
    {
      [specsFile]: [
        'mod Digit -- for this package alone',
        '{- A comment',
        '   of two lines. -}',
        'pub from Rattle.core.specs.Text.Char use digit_value',
        'pub from Rattle.rattlebell__hex.specs.Digit use IsDigit, base as radix',
        'pub use Rattle.rattlebell__hex.specs.Digit',
        '',
      ].join('\n'),
      [proofsFile]: `${head}\npub mod Tactic\npub from Tactic use default_tactic\n`,
    },
    [],
  );

  itJudges(
    'refuses a proofs/Lib.antt that is missing, and one that differs from the root without contracts',
    {
      'packages/json/rattlebell.json': '{}',
      'packages/url/proofs/Lib.antt': `${head}\npub mod Tactic\npub from Tactic use default_tactic\n`,
    },
    [
      'packages/json/proofs/Lib.antt: is missing, and every package carries it',
      'packages/url/proofs/Lib.antt: differs from the root proofs/Lib.antt, ' +
        'but no .antt file stands beside it that would need that',
    ],
  );

  for (const { count, text } of [
    { count: 0, text: `${head}\npub from Digit use digit-default_tactic\n` },
    { count: 0, text: `${head}\n-- ${tactic}` },
    { count: 2, text: `${head}\n${tactic}pub from Digit use digits as default_tactic\n` },
  ])
  {
    itJudges(`refuses contracts with ${count} default tactics in ${JSON.stringify(text.slice(head.length))}`, {
      [proofsFile]: text,
    }, [`${proofsFile}: gives on ${count} default tactics, and not one`]);
  }

  itJudges(
    'refuses each line of a list that is no export, or that goes on in the next one',
    {
      [specsFile]: 'abbrev pub base : ℕ\npub from Digit use base,\n    IsDigit\n',
      [proofsFile]: `${head}\n${tactic}\npub ruleset on_digits = (auto, append-nil)\n`,
    },
    [
      buildLineFault(proofsFile, 'pub ruleset on_digits = (auto, append-nil)'),
      buildLineFault(specsFile, 'abbrev pub base : ℕ'),
      buildLineFault(specsFile, 'pub from Digit use base,'),
      buildLineFault(specsFile, '    IsDigit'),
    ],
  );

  itJudges(
    'refuses an axiom in the specs, the lemmas, and the proofs',
    {
      'packages/hex/specs/Digit.antt': 'axiom pub base : ℕ\n',
      'packages/hex/lemmas/deep/More.antt': 'from Prim.Axiom use lem\n',
      'packages/hex/proofs/Digit.antt': 'text = bytes "--" ∙ Prim.Axiom.lem\n',
    },
    [
      buildAxiomFault('packages/hex/lemmas/deep/More.antt'),
      buildAxiomFault('packages/hex/proofs/Digit.antt'),
      buildAxiomFault('packages/hex/specs/Digit.antt'),
    ],
  );

  itJudges(
    'takes no comment, no text, and no part of a name for an axiom',
    {
      'packages/hex/proofs/Digit.antt': [
        '-- This takes no axiom , such as Prim.Axiom.lem',
        '{- Nor an axiom : here. -}',
        'no_axiom-- = bytes "an axiom of Prim.Axiom"',
        'axiom-free = Other.Prim.Axiom',
        '',
      ].join('\n'),
    },
    [],
  );

  itJudges(
    'takes two hyphens behind a bracket or a text for a comment, and those that end a name for none',
    {
      'packages/hex/proofs/Digit.antt': [
        'one = (Type 0)-- takes no axiom here',
        'two = bytes "a"-- takes no axiom here',
        'three = { base }-- takes no axiom here',
        'four = (base,-- takes no axiom here',
        '  base)',
        'five = (-- takes no axiom here',
        '  base)',
        'six : ⦃-- takes no axiom here',
        '  A : Type 0⦄-- takes no axiom here',
        'seven = Type 0;-- takes no axiom here',
        'eight = «base»-- takes no axiom here',
        '',
      ].join('\n'),
      'packages/hex/lemmas/Laws.antt': 'to_ℕ-- axiom\n',
      'packages/hex/lemmas/More.antt': 'xs = [ base ]-- axiom\n',
    },
    [buildAxiomFault('packages/hex/lemmas/Laws.antt'), buildAxiomFault('packages/hex/lemmas/More.antt')],
  );

  itJudges(
    'refuses an axiom below a comment or a line with one quote, and behind a text with an escaped one',
    {
      'packages/hex/lemmas/Laws.antt': 'one = (Type 0)-- 5" wide\naxiom pub base : ℕ\ntext = bytes "a"\n',
      'packages/hex/proofs/Digit.antt': 'one = 5"\naxiom pub base : ℕ\ntext = bytes "a"\n',
      'packages/hex/specs/Digit.antt': 'text = bytes "\\" axiom" ∙ Prim.Axiom.lem\n',
    },
    [
      buildAxiomFault('packages/hex/lemmas/Laws.antt'),
      buildAxiomFault('packages/hex/proofs/Digit.antt'),
      buildAxiomFault('packages/hex/specs/Digit.antt'),
    ],
  );

  itJudges(
    'reads a comment in a comment, and one that never closes to the end of the text',
    {
      [specsFile]: 'pub mod Digit\n{- old {- older -} takes no axiom here -}\n',
      'packages/hex/proofs/Digit.antt': '{- old {- older -} takes no axiom here -}\nbase = 16\n',
      'packages/hex/lemmas/Laws.antt': 'base = 16\n{- old {- older -}\naxiom pub base : ℕ\n',
      'packages/hex/lemmas/More.antt': '{- old {- older -} -}\naxiom pub base : ℕ\n',
      'packages/hex/lemmas/Wide.antt': 'one : ⦃A : Type 0⦄-- {- wide\naxiom pub base : ℕ\n',
    },
    [buildAxiomFault('packages/hex/lemmas/More.antt'), buildAxiomFault('packages/hex/lemmas/Wide.antt')],
  );

  itJudges(
    'accepts the default tactic with a comment behind it',
    { [proofsFile]: `${head}\n${tactic.trimEnd()} -- of Rattle\n` },
    [],
  );

  itJudges(
    'takes no file and no hidden folder in packages/ for a package',
    { 'packages/.DS_Store': '', 'packages/.cache/notes.md': 'none\n' },
    [],
  );

  itJudges(
    'holds each file to a list that git merges by union, in whatever form .gitattributes says so',
    {
      '.gitattributes': 'packages/*/specs/Lemmas.antt merge=union text\npackages/*/lemmas/Laws.antt\tmerge=union\n',
      'packages/hex/specs/Lemmas.antt': 'abbrev pub base : ℕ\n',
      'packages/hex/lemmas/Laws.antt': 'abbrev pub base : ℕ\n',
    },
    [
      buildLineFault('packages/hex/lemmas/Laws.antt', 'abbrev pub base : ℕ'),
      buildLineFault('packages/hex/specs/Lemmas.antt', 'abbrev pub base : ℕ'),
    ],
  );

  itJudges(
    'refuses a list that names a thing twice, once for each thing',
    {
      [specsFile]: [
        'pub mod Digit',
        'mod Digit',
        'pub use Rattle.rattlebell__hex.specs.Digit as digit',
        'pub use Rattle.rattlebell__hex.specs.Digit',
        'pub use Rattle.rattlebell__hex.specs.Encode as digit',
        'pub from Digit use base',
        'pub from Digit use base',
        'pub from Digit use *',
        '',
      ].join('\n'),
      [proofsFile]: `${head}${head}\n${tactic}`,
    },
    [
      buildRepeatFault(proofsFile, 'from RattleGenerated.Prelude use ThisTarget'),
      buildRepeatFault(proofsFile, '⦃this_target : ThisTarget⦄ where'),
      buildRepeatFault(specsFile, 'mod Digit'),
      buildRepeatFault(specsFile, 'use Rattle.rattlebell__hex.specs.Digit'),
      buildRepeatFault(specsFile, 'as digit'),
      buildRepeatFault(specsFile, 'from Digit'),
    ],
  );

  itJudges(
    'refuses a spec that names the code of its package',
    {
      'packages/hex/specs/Digit.antt': 'use Rattle.rattlebell__hex.crate.src\n',
      'packages/hex/specs/deep/More.antt':
        'from Rattle.rattlebell__hex.crate.contracts use base-value\nuse Rattle.rattlebell__hex.crate as code\n',
    },
    [
      buildCodeFault('packages/hex/specs/Digit.antt', 'Rattle.rattlebell__hex.crate.src'),
      buildCodeFault('packages/hex/specs/deep/More.antt', 'Rattle.rattlebell__hex.crate.contracts'),
      buildCodeFault('packages/hex/specs/deep/More.antt', 'Rattle.rattlebell__hex.crate'),
    ],
  );

  itJudges(
    'accepts a spec that names types, declarations, and another package, and a law and a proof that name the code',
    {
      'packages/hex/specs/Digit.antt': [
        '-- Not from Rattle.rattlebell__hex.crate.src',
        'from Rattle.rattlebell__hex.types use Digit',
        'from Rattle.rattlebell__hex.crate.declarations use sink-Serialize-Members',
        'use Rattle.rattlebell__url.crate.src',
        '',
      ].join('\n'),
      'packages/hex/lemmas/Laws.antt': 'use Rattle.rattlebell__hex.crate.src\n',
      'packages/hex/proofs/Digit.antt': 'use Rattle.rattlebell__hex.crate.needs as needs\n',
    },
    [],
  );

  const commitOnBranch = async (repositoryFolder, branch, changeFiles) =>
  {
    runGit(repositoryFolder, ['checkout', '--quiet', '-b', branch, 'main']);
    await changeFiles();
    runGit(repositoryFolder, ['commit', '--quiet', '--all', '--message', `feat(hex): change ${branch}`]);
  };

  it('accepts what git makes of two branches that add a module each, without a conflict', async () =>
  {
    // A branch adds the lines of its module behind those that stand, so both branches change the same place.
    const addModule = (repositoryFolder, name) =>
      commitOnBranch(repositoryFolder, name, async () =>
      {
        const specsPath = `Rattle.rattlebell__hex.specs.${name}`;

        await appendFile(
          join(repositoryFolder, specsFile),
          `pub mod ${name}\npub use ${specsPath} as ${name.toLowerCase()}\n`,
        );
        await appendFile(join(repositoryFolder, proofsFile), `pub mod ${name}\npub from ${name} use *\n`);
      });

    await withTestFiles(checkoutFiles, async (repositoryFolder) =>
    {
      await addModule(repositoryFolder, 'Encode');
      await addModule(repositoryFolder, 'Decode');
      runGit(repositoryFolder, ['rebase', '--quiet', 'Encode']);

      const readLines = async (file) => (await readFile(join(repositoryFolder, file), 'utf8')).trimEnd().split('\n');

      assert.deepEqual((await readLines(specsFile)).slice(-4), [
        'pub mod Encode',
        'pub use Rattle.rattlebell__hex.specs.Encode as encode',
        'pub mod Decode',
        'pub use Rattle.rattlebell__hex.specs.Decode as decode',
      ]);
      assert.deepEqual((await readLines(proofsFile)).slice(-4), [
        'pub mod Encode',
        'pub from Encode use *',
        'pub mod Decode',
        'pub from Decode use *',
      ]);

      const run = await runTestScript(repositoryFolder, [process.execPath, 'scripts/check-proofs.mjs']);

      assert.deepEqual(run, { status: 0, stdout: '', stderr: '' });
    });
  });

  it('refuses the wide export that git brings back beside the one a branch narrowed', async () =>
  {
    const wideFiles = { ...checkoutFiles, [specsFile]: 'pub mod Digit\npub from Digit use base, rest\n' };

    await withTestFiles(wideFiles, async (repositoryFolder) =>
    {
      const specsPath = join(repositoryFolder, specsFile);

      await commitOnBranch(repositoryFolder, 'Narrow', () =>
        writeFile(specsPath, 'pub mod Digit\npub from Digit use base\n'),
      );
      await commitOnBranch(repositoryFolder, 'Encode', () => appendFile(specsPath, 'pub mod Encode\n'));
      runGit(repositoryFolder, ['rebase', '--quiet', 'Narrow']);

      const run = await runTestScript(repositoryFolder, [process.execPath, 'scripts/check-proofs.mjs']);

      assert.deepEqual(run, { status: 1, stdout: '', stderr: `${buildRepeatFault(specsFile, 'from Digit')}\n` });
    });
  });
});
