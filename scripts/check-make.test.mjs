import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import {
  findKindFaults,
  findListFaults,
  findOrderFaults,
  findRefusalFaults,
  findTextFaults,
  kinds,
  listAnchors,
  placeLines,
  readAnswer,
} from './check-make.mjs';
import { withTestScript } from './release/test-repository.mjs';
import { root } from './root-check.mjs';

const jobPart = { words: ['job', 'OpenCabin'], file: 'src/open_cabin.rt', places: ['modules', 'jobs'] };

const jobAnswer = {
  file: 'src/open_cabin.rt',
  lines: [
    { place: 'modules', line: 'mod open_cabin;', list: null },
    { place: 'jobs', line: '.join(crate::open_cabin::jobs())', list: null },
  ],
  guide: 'https://rattlebell.com/packages/rattlebell__rattlevel#user-content-a-job',
};

const answerWith = (answer) => ({ status: 0, stdout: JSON.stringify(answer), stderr: 'bell: built\n' });

describe('readAnswer', () =>
{
  it('gives the lines of a part, past what bell says on the standard error', () =>
  {
    assert.deepEqual(readAnswer(jobPart, answerWith(jobAnswer)), { lines: jobAnswer.lines, faults: [] });
  });

  const wrongAnswers = [
    { name: 'a call that fails', run: { status: 1, stdout: '', stderr: 'no\n' }, fault: /gives no JSON .*exit 1\nno/u },
    { name: 'a text that is no JSON', run: { status: 0, stdout: 'Wrote it', stderr: '' }, fault: /gives no JSON/u },
    { name: 'another file', run: answerWith({ ...jobAnswer, file: 'src/a.rt' }), fault: /names the file src\/a\.rt/u },
    {
      name: 'a missing line',
      run: answerWith({ ...jobAnswer, lines: jobAnswer.lines.slice(0, 1) }),
      fault: /gives lines for modules, and due are modules, jobs/u,
    },
    {
      name: 'a list for a place that has none',
      run: answerWith({ ...jobAnswer, lines: jobAnswer.lines.map((line) => ({ ...line, list: 'fn jobs() {}' })) }),
      fault: /gives for modules the line/u,
    },
    { name: 'no guide', run: answerWith({ ...jobAnswer, guide: null }), fault: /gives no guide/u },
    {
      name: 'a guide whose heading is gone',
      run: answerWith({ ...jobAnswer, guide: `${jobAnswer.guide}-that-is-gone` }),
      fault: /gives no guide .*a-job-that-is-gone/u,
    },
    {
      name: 'a guide of a package that is not here',
      run: answerWith({ ...jobAnswer, guide: jobAnswer.guide.replace('__rattlevel', '__gone') }),
      fault: /gives no guide .*rattlebell__gone/u,
    },
  ];

  for (const testCase of wrongAnswers)
  {
    it(`gives a fault and no line for ${testCase.name}`, () =>
    {
      const { lines, faults } = readAnswer(jobPart, testCase.run);

      assert.deepEqual(lines, []);
      assert.match(faults[0], testCase.fault);
    });
  }

  it('asks for the whole function of the migrations', () =>
  {
    const part = { words: ['migration', 'a'], file: 'src/a.rt', places: ['migrations'] };
    const line = { place: 'migrations', line: 'migrations.extend(crate::a::migrations());', list: null };
    const { faults } = readAnswer(part, answerWith({ ...jobAnswer, file: 'src/a.rt', lines: [line] }));

    assert.equal(faults.length, 1);
    assert.match(faults[0], /and the list null/u);
  });
});

describe('listAnchors', () =>
{
  it('gives the anchor of each heading as GitHub does, and none for a line of a code block', () =>
  {
    const markdown = '# @rattlebell/a_b\n\n```sh\n# Not a heading\n```\n\n## Several, at once: `x`\n\n#no heading\n';

    assert.deepEqual(listAnchors(markdown), ['rattlebella_b', 'several-at-once-x']);
  });
});

describe('placeLines', () =>
{
  const readTour = () =>
    new Map(
      ['rattlebell.json', 'src/main.rt', 'src/checks.rt', 'src/news.rt'].map((file) => [
        file,
        readFileSync(join(root, 'examples', 'tour', file), 'utf8'),
      ]),
    );

  const listOf = (name, module) => `fn ${name}() -> Vec<A> {\n    crate::${module}::${name}()\n}`;

  it('finds each anchor in the tour, and keeps the order of the lines', () =>
  {
    const lineOf = (place, line, list = null) => ({ place, line, list });
    const placesOfMain = ['modules', 'routes', 'middleware', 'listeners', 'commands'];
    const { texts, faults } = placeLines(readTour(), [
      { lines: [lineOf('migrations', 'migrations.extend(crate::a::migrations());', listOf('migrations', 'a'))] },
      { lines: [lineOf('migrations', 'migrations.extend(crate::b::migrations());', listOf('migrations', 'b'))] },
      { lines: placesOfMain.map((place) => lineOf(place, `/${place}/`)) },
      { lines: [lineOf('jobs', '/jobs/'), lineOf('checks', '/checks/')] },
    ]);

    assert.deepEqual(faults, []);

    const main = texts.get('src/main.rt');

    assert.match(main, /queue::migrations\(\)\);\n.*crate::a::.*\n.*crate::b::.*\n    migrations\n\}/u);
    assert.match(main, /\/modules\/\nmod first_route;/u);
    assert.match(main, /\/routes\/\n\.routes\(define_club\)/u);
    assert.match(texts.get('src/news.rt'), /Jobs::new\(\)\/jobs\/\n\.on\(tell_member\)/u);
    assert.match(texts.get('src/checks.rt'), /made_checks::check\(&handle\)\.await\?;\n\/checks\/\nprintln!/u);
  });

  it('puts the whole functions in for a part that asks for them', () =>
  {
    const { texts, faults } = placeLines(readTour(), [
      { lines: [{ place: 'seeders', line: '', list: listOf('seeders', 'a') }], isPlacedByList: true },
      { lines: [{ place: 'migrations', line: '', list: listOf('migrations', 'b') }], isPlacedByList: true },
    ]);

    assert.deepEqual(faults, []);

    const main = texts.get('src/main.rt');

    assert.ok(main.includes(`${listOf('seeders', 'a')}\nfn lone_commands()`));
    assert.ok(main.includes('migrations::commands(migrations, seeders)'));
    assert.ok(main.includes('mod listed_migrations;\n'));
    assert.ok(main.includes('migrations.extend(crate::listed_migrations::migrations());\n    migrations\n}'));
    assert.equal(texts.get('src/listed_migrations.rt'), `pub ${listOf('migrations', 'b')}\n`);
  });

  it('makes the added package a dependency by its path', () =>
  {
    const line = { place: 'packages', line: 'bell add @rattlebell/rattlevel_mail', list: null };
    const { texts, faults } = placeLines(readTour(), [{ lines: [line] }]);
    const { dependencies } = JSON.parse(texts.get('rattlebell.json'));

    assert.deepEqual(faults, []);
    assert.deepEqual(dependencies.rattlebell__rattlevel_mail, { path: '../../packages/rattlevel_mail' });
    assert.ok('rattlebell__rattlevel_sqlite' in dependencies);
  });

  const wrongTexts = [
    { name: 'gone', change: () => 'Jobs::new()', count: 0 },
    { name: 'there twice', change: (text) => text + text, count: 2 },
  ];

  for (const testCase of wrongTexts)
  {
    it(`names the place, the file, and the text of an anchor that is ${testCase.name}`, () =>
    {
      const tour = readTour();
      const texts = new Map([...tour, ['src/news.rt', testCase.change(tour.get('src/news.rt'))]]);
      const { faults } = placeLines(texts, [{ lines: [{ place: 'jobs', line: '.join(a())', list: null }] }]);

      assert.deepEqual(faults, [
        `jobs: src/news.rt holds ".on(tell_member)" ${testCase.count} times, and due is once`,
      ]);
    });
  }
});

describe('what the calls of check-make.mjs are held to', () =>
{
  it('finds a placeholder that is left, and a due text that is missing', () =>
  {
    assert.deepEqual(findTextFaults({ file: 'src/a.rt' }, 'pub struct $type;'), [
      'src/a.rt: still holds the placeholder $type',
    ]);
    assert.deepEqual(findTextFaults({ file: 'src/a.rt', dueTexts: ['struct A', 'use b;'] }, 'pub struct A;'), [
      'src/a.rt: does not hold "use b;"',
    ]);
    assert.deepEqual(findTextFaults({ file: 'src/a.rt' }, 'pub struct A;'), []);
  });

  it('takes a refusal that says why, and names one that does not, or that prints or passes', () =>
  {
    const refusal = { words: ['policy', 'Cabin'], status: 2, saidTexts: ['--user'] };
    const run = { status: 2, stdout: '', stderr: 'it needs --user\n' };

    assert.deepEqual(findRefusalFaults(refusal, run), []);
    assert.equal(findRefusalFaults(refusal, { ...run, stderr: 'no\n' }).length, 1);
    assert.equal(findRefusalFaults(refusal, { ...run, stdout: '{}' }).length, 1);
    assert.equal(findRefusalFaults(refusal, { ...run, status: 0 }).length, 1);
  });

  it('asks for each kind in a line of its own', () =>
  {
    const lines = kinds.map((kind) => `  ${kind}  What it is.`);

    assert.deepEqual(findListFaults({ status: 0, stdout: lines.join('\n'), stderr: '' }), []);
    assert.match(findListFaults({ status: 0, stdout: lines.slice(1).join('\n'), stderr: '' })[0], /\(model\)/u);
    assert.equal(findListFaults({ status: 0, stdout: kinds.join(' '), stderr: '' }).length, 1);
  });

  it('names a kind that the program lists and no part has, and one that it does not list', () =>
  {
    const listOf = (listedKinds) => answerWith(listedKinds.map((kind) => ({ kind, about: 'What it is.' })));

    assert.deepEqual(findKindFaults(listOf(kinds)), []);
    assert.deepEqual(findKindFaults(listOf([...kinds, 'channel'])), [
      'make --json: lists the kind channel, of which scripts/check-make.mjs makes no part',
    ]);
    assert.deepEqual(findKindFaults(listOf(kinds.filter((kind) => kind !== 'job'))), [
      'make --json: does not list the kind job',
    ]);
    assert.match(findKindFaults(answerWith(kinds))[0], /gives no JSON with the kinds/u);
  });

  it('asks for a migration that sorts behind the later one', () =>
  {
    const textOf = (name) => `vec![Migration::new("${name}", a, b)]`;

    assert.deepEqual(findOrderFaults('src/a.rt', textOf('3000_01_01_000000_a'), '2999_12_31_z'), []);
    assert.equal(findOrderFaults('src/a.rt', textOf('2026_12_28_150000_a'), '2999_12_31_z').length, 1);
    assert.equal(findOrderFaults('src/a.rt', '', '2999_12_31_z').length, 1);
  });
});

// A bell that freezes the lock where the environment sets CI, so that it refuses an install without the flag against
// that, and that makes each part with the texts and the places that are due. It refuses no call and lists no kind.
const bell = `#!/usr/bin/env node
const { appendFileSync, writeFileSync } = require('node:fs');
const { isDeepStrictEqual } = require('node:util');

const words = process.argv.slice(2);

appendFileSync(process.env.COMMAND_LOG, \`bell \${words.join(' ')}\\n\`);

if (words[0] === 'install')
{
  process.exit(process.env.CI && !words.includes('--no-frozen-lockfile') ? 1 : 0);
}

const { parts } = require('../scripts/check-make.mjs');
const said = words.slice(words.indexOf('make') + 1);
const part = parts.find((due) => isDeepStrictEqual([...due.words, '--json'], said));

if (part !== undefined)
{
  const hasList = (place) => ['migrations', 'seeders'].includes(place);
  const lines = part.places.map((place) => ({ place, line: '', list: hasList(place) ? '' : null }));

  writeFileSync(part.file, (part.dueTexts ?? []).join('\\n'));
  console.log(JSON.stringify({ file: part.file, lines, guide: '${jobAnswer.guide}' }));
}
`;

describe('check-make.mjs', () =>
{
  it('installs where the environment sets CI, though the lock does not fit', async () =>
  {
    const tourFiles = ['rattlebell.json', 'src/main.rt', 'src/checks.rt', 'src/news.rt'].map((file) => [
      `examples/tour/${file}`,
      readFileSync(join(root, 'examples', 'tour', file), 'utf8'),
    ]);
    const files = {
      ...Object.fromEntries(tourFiles),
      'bin/bell': bell,
      'packages/rattlevel/README.md': '## A job\n',
      'tests/made/made_checks.rt': '',
      'tests/rattlebell.lock': '{}',
    };
    const command = [process.execPath, 'scripts/check-make.mjs', 'bin/bell', 'by-bell'];
    const { stderr, installs } = await withTestScript(files, command, { CI: 'true' }, async (run) => ({
      ...(await run.waitForExit()),
      installs: run.readCommands('bell').filter((line) => line.startsWith('bell install')),
    }));

    assert.deepEqual(installs, Array(2).fill('bell install --no-frozen-lockfile'), stderr);
    assert.doesNotMatch(stderr, /the install/u);
  });
});
