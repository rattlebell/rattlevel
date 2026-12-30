import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import {
  editedFiles,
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
import { root } from './root-check.mjs';

const jobPart = { words: ['job', 'OpenCabin'], files: ['src/open_cabin.rt'], places: ['modules', 'jobs'] };

const jobAnswer = {
  files: ['src/open_cabin.rt'],
  lines: [
    { place: 'modules', line: 'mod open_cabin;' },
    { place: 'jobs', line: '.join(crate::open_cabin::jobs())' },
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
    {
      name: 'a file too many',
      run: answerWith({ ...jobAnswer, files: [...jobAnswer.files, 'src/a.rt'] }),
      fault: /names the files \["src\/open_cabin\.rt","src\/a\.rt"\], and due are \["src\/open_cabin\.rt"\]/u,
    },
    {
      name: 'a missing line',
      run: answerWith({ ...jobAnswer, lines: jobAnswer.lines.slice(0, 1) }),
      fault: /gives lines for modules, and due are modules, jobs/u,
    },
    {
      name: 'a line that is no text',
      run: answerWith({ ...jobAnswer, lines: jobAnswer.lines.map(({ place }) => ({ place, line: null })) }),
      fault: /gives a line that is no text/u,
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
  // The list of the seeders is one that the program writes, and the tour has none.
  const seeders = 'mod cabin;\n\npub fn seeders() -> Vec<Seeder> {\n    vec![\n        cabin::seeder(),\n    ]\n}\n';
  const readTour = () =>
    new Map(
      editedFiles.map((file) => [
        file,
        file === 'src/seeders.rt' ? seeders : readFileSync(join(root, 'examples', 'tour', file), 'utf8'),
      ]),
    );

  it('finds each anchor in the tour, and keeps the order of the lines', () =>
  {
    const { texts, faults } = placeLines(readTour(), [
      { place: 'migrations', line: 'a::migration(),' },
      { place: 'migrations', line: 'b::migration(),' },
      ...['modules', 'listeners', 'commands', 'routes', 'middleware', 'migration-modules', 'jobs', 'checks'].map(
        (place) => ({ place, line: `/${place}/` }),
      ),
      { place: 'seeder-modules', line: '/seeder-modules/' },
      { place: 'seeders', line: '/seeders/' },
    ]);

    assert.deepEqual(faults, []);
    assert.match(texts.get('src/main.rt'), /\/modules\/\nmod checks;/u);
    assert.match(texts.get('src/main.rt'), /\/listeners\/\n\.on_stop\(/u);
    assert.match(texts.get('src/main.rt'), /\/commands\/\n\.commands\(lone_commands\(\)\)/u);
    assert.match(texts.get('src/routes.rt'), /\/middleware\/\nroutes\.middleware\([^/]*\/routes\/\nroutes\.get\(/u);
    assert.match(texts.get('src/migrations.rt'), /\/migration-modules\/\nmod create_users;/u);
    assert.match(texts.get('src/migrations.rt'), /migration\(\),\na::migration\(\),\nb::migration\(\),\n {4}\];/u);
    assert.match(texts.get('src/seeders.rt'), /\/seeder-modules\/\nmod cabin;/u);
    assert.match(texts.get('src/seeders.rt'), /cabin::seeder\(\),\n\/seeders\/\n {4}\]\n\}/u);
    assert.match(texts.get('src/news.rt'), /Jobs::new\(\)\/jobs\/\n\.on\(tell_user\)/u);
    assert.match(texts.get('src/checks.rt'), /\/checks\/\ncheck_home\(&client\)\.await\?;/u);
  });

  it('puts a list in the place of the one that the application takes', () =>
  {
    const { texts, faults } = placeLines(readTour(), [
      { place: 'migration-list', line: '.commands(commands(crate::migrations::migrations, Vec::new))' },
      { place: 'seeder-list', line: 'crate::seeders::seeders' },
    ]);
    const main = texts.get('src/main.rt');

    assert.deepEqual(faults, []);
    assert.ok(main.includes('.commands(commands(crate::migrations::migrations, crate::seeders::seeders))\n'));
    assert.ok(!main.includes('schema::commands('));
  });

  it('leaves the manifest as it is for a package that the tour has, and names one that it lacks', () =>
  {
    const placePackage = (name) =>
      placeLines(readTour(), [{ place: 'packages', line: `bell add @rattlebell/${name}` }]);
    const { texts, faults } = placePackage('rattlevel_mail');

    assert.deepEqual(faults, []);
    assert.equal(texts.get('rattlebell.json'), readTour().get('rattlebell.json'));
    assert.match(placePackage('rattlevel_gone').faults[0], /^packages: rattlebell\.json holds .*_gone.* 0 times/u);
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
      const { faults } = placeLines(texts, [{ place: 'jobs', line: '.join(a())' }]);

      assert.deepEqual(faults, [`jobs: src/news.rt holds ".on(tell_user)" ${testCase.count} times, and due is once`]);
    });
  }
});

describe('what the calls of check-make.mjs are held to', () =>
{
  it('finds a placeholder that is left, and a due text that is missing', () =>
  {
    assert.deepEqual(findTextFaults('src/a.rt', 'pub struct $type;'), ['src/a.rt: still holds the placeholder $type']);
    assert.deepEqual(findTextFaults('src/a.rt', 'pub struct A;', ['struct A', 'use b;']), [
      'src/a.rt: does not hold "use b;"',
    ]);
    assert.deepEqual(findTextFaults('src/a.rt', 'pub struct A;'), []);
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
    const textOf = (name) => `Migration::new("${name}", up, down)`;

    assert.deepEqual(findOrderFaults('src/a.rt', textOf('3000_01_01_000000_a'), '2999_12_31_z'), []);
    assert.equal(findOrderFaults('src/a.rt', textOf('2026_12_28_150000_a'), '2999_12_31_z').length, 1);
    assert.equal(findOrderFaults('src/a.rt', '', '2999_12_31_z').length, 1);
  });
});
