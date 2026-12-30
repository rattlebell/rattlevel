import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appendFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { runGit, runTestScript, withTestFiles } from './release/test-repository.mjs';
import { root } from './root-check.mjs';
import { itJudgesFiles } from './test-root-check.mjs';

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

// One test: the check of this checkout with these files in place of its own prints these fault lines and no other, and
// accepts it when there is none.
const itJudges = (name, files, faultLines) =>
  itJudgesFiles('check-proofs.mjs', name, { ...checkoutFiles, ...files }, faultLines);

const buildLineFault = (file, line) =>
  `${file}: holds "${line}", and git merges the file as a list of exports, each whole in one line`;

const buildAxiomFault = (file) => `${file}: takes an axiom, which no proof here does`;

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

  it('accepts what git makes of two branches that add a module each, without a conflict', async () =>
  {
    // A branch adds the lines of its module behind those that stand, so both branches change the same place.
    const addModule = async (repositoryFolder, name) =>
    {
      const specsPath = `Rattle.rattlebell__hex.specs.${name}`;

      runGit(repositoryFolder, ['checkout', '--quiet', '-b', name, 'main']);
      await appendFile(
        join(repositoryFolder, specsFile),
        `pub mod ${name}\npub use ${specsPath} as ${name.toLowerCase()}\n`,
      );
      await appendFile(join(repositoryFolder, proofsFile), `pub mod ${name}\npub from ${name} use *\n`);
      runGit(repositoryFolder, ['commit', '--quiet', '--all', '--message', `feat(hex): prove ${name}`]);
    };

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
});
