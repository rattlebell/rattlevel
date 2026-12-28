import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import {
  findListFaults,
  findOrderFaults,
  findPlaceholderFaults,
  findRefusalFaults,
  kinds,
  placeLines,
  readAnswer,
} from './check-make.mjs';
import { root } from './root-check.mjs';

const jobPart = { words: ['job', 'OpenCabin'], file: 'src/open_cabin.rt', places: ['modules', 'jobs'] };

const jobAnswer = {
  file: 'src/open_cabin.rt',
  lines: [
    { place: 'modules', line: 'mod open_cabin;', list: null },
    { place: 'jobs', line: '.join(crate::open_cabin::jobs())', list: null },
  ],
  guide: 'https://rattlebell.com/',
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
  it('finds a placeholder that is left', () =>
  {
    assert.deepEqual(findPlaceholderFaults('src/a.rt', 'pub struct $type;'), [
      'src/a.rt: still holds the placeholder $type',
    ]);
    assert.deepEqual(findPlaceholderFaults('src/a.rt', 'pub struct A;'), []);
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

    assert.equal(kinds.length, 12);
    assert.deepEqual(findListFaults({ status: 0, stdout: lines.join('\n'), stderr: '' }), []);
    assert.match(findListFaults({ status: 0, stdout: lines.slice(1).join('\n'), stderr: '' })[0], /\(model\)/u);
    assert.equal(findListFaults({ status: 0, stdout: kinds.join(' '), stderr: '' }).length, 1);
  });

  it('asks for a migration that sorts behind the later one', () =>
  {
    const textOf = (name) => `vec![Migration::new("${name}", a, b)]`;

    assert.deepEqual(findOrderFaults('src/a.rt', textOf('3000_01_01_000000_a'), '2999_12_31_z'), []);
    assert.equal(findOrderFaults('src/a.rt', textOf('2026_12_28_150000_a'), '2999_12_31_z').length, 1);
    assert.equal(findOrderFaults('src/a.rt', '', '2999_12_31_z').length, 1);
  });
});
