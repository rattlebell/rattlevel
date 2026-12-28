import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { withTestScript } from './release/test-repository.mjs';

// A rattlevel that writes the files of the folder new-project as the project.
const rattlevel = `#!/usr/bin/env bash
set -eu
[ "$*" = "new tour --database sqlite" ]
cp -R "$(dirname "$0")/../new-project" tour
`;

// Each file that a list of the script names, and one that none names.
const newFiles = {
  '.env': 'APP_KEY=drawn\n',
  'rattlebell.json': '{ "name": "tour" }\n',
  'public/site.css': 'main {\n  margin: auto;\n}\n',
  'src/checks.rt': 'use rattlebell__rattlevel::testing::Client;\n\ncheck_home();\n',
  'src/main.rt': 'mod checks;\nmod routes;\n\nfn main() {\n}\n',
  'src/migrations.rt': 'fn migrations() {\n    vec![\n        create_users(),\n    ]\n}\n',
  'src/pages.rt': 'HomePage = "home";\n',
  'src/routes.rt':
    'use rattlebell__rattlevel::auth::{Csrf, Sessions};\nuse crate::pages::show_home;\n\nroutes.get("/", show_home);\n',
  'views/home.html': '<h1>tour</h1>\n',
};

// The tour with lines of its own, and with others in the place of those that the lists name.
const tourFiles = {
  'public/site.css': newFiles['public/site.css'],
  'rattlebell.json': '{ "name": "tour", "license": "Apache-2.0" }\n',
  'src/checks.rt': 'use rattlebell__rattlevel::testing::{Client, FakeDriver};\n\ncheck_home();\ncheck_list();\n',
  'src/main.rt': 'mod checks;\nmod form;\nmod routes;\n\nfn main() {\n}\n',
  'src/migrations.rt': 'fn migrations() {\n    let all = vec![\n        create_users(),\n    ];\n    all\n}\n',
  'src/pages.rt': 'HomePage = "home";\nAboutPage = "about";\n',
  'src/routes.rt': 'use crate::pages::{show_about, show_home};\n\nroutes.get("/", show_home);\n',
  'src/walks.rt': 'struct Walk;\n',
  'views/home.html': '<h1>Walking club</h1>\n',
};

const placeBelow = (folder, files) =>
  Object.fromEntries(Object.entries(files).map(([path, text]) => [`${folder}/${path}`, text]));

// Without the files of these names.
const leaveOut = (files, ...names) =>
  Object.fromEntries(Object.entries(files).filter(([path]) => !names.includes(path)));

const runCheck = (project, tour, command = 'node scripts/check-tour.mjs bin/rattlevel') =>
  withTestScript(
    { 'bin/rattlevel': rattlevel, ...placeBelow('new-project', project), ...placeBelow('examples/tour', tour) },
    ['bash', '-c', command],
  );

const writeRemedy = 'so run node scripts/check-tour.mjs <rattlevel> --write';
const followRemedy = 'so the tour has to follow, and with it the block of the guide in packages/rattlevel/README.md';

const tellFaults = (...lines) => ({ status: 1, stdout: '', stderr: lines.map((line) => `${line}\n`).join('') });

const itTells = (name, project, tour, ...faultLines) =>
{
  it(name, async () => assert.deepEqual(await runCheck(project, tour), tellFaults(...faultLines)));
};

describe('check-tour.mjs', () =>
{
  it('accepts a tour that adds lines and files, and replaces the lines and the page that the lists name', async () =>
  {
    assert.deepEqual(await runCheck(newFiles, tourFiles), { status: 0, stdout: '', stderr: '' });
  });

  itTells(
    'names the first line that an untouched file lacks',
    newFiles,
    { ...tourFiles, 'public/site.css': 'main {\n  margin: 0;\n' },
    `examples/tour/public/site.css: lacks the line "  margin: auto;" of a new project at line 2, ${writeRemedy}`,
  );

  itTells(
    'names an untouched file that holds more than the new one',
    newFiles,
    { ...tourFiles, 'public/site.css': `${newFiles['public/site.css']}body {}\n` },
    `examples/tour/public/site.css: lacks an empty line of a new project at line 4, ${writeRemedy}`,
  );

  itTells(
    'names an untouched file that goes on where the new one ends without a line break',
    { ...newFiles, 'public/site.css': 'main {}' },
    { ...tourFiles, 'public/site.css': 'main {}\nbody {}\n' },
    `examples/tour/public/site.css: goes on behind line 1, where a new project ends, ${writeRemedy}`,
  );

  itTells(
    'names each file that the tour lacks',
    newFiles,
    leaveOut(tourFiles, 'public/site.css', 'src/pages.rt', 'views/home.html'),
    `examples/tour/public/site.css: is missing, and a new project has it, ${writeRemedy}`,
    `examples/tour/src/pages.rt: is missing, and a new project has it, ${followRemedy}`,
    `examples/tour/views/home.html: is missing, and a new project has it, ${followRemedy}`,
  );

  itTells(
    'names the first new line that a file which the guide adds to lacks',
    { ...newFiles, 'src/main.rt': 'mod checks;\nmod routes;\nmod site;\nmod jobs;\n\nfn main() {\n}\n' },
    tourFiles,
    `examples/tour/src/main.rt: lacks the line "mod site;" of a new project at its place, ${followRemedy}`,
  );

  itTells(
    'names a line that stands in another order',
    newFiles,
    { ...tourFiles, 'src/main.rt': 'mod routes;\nmod checks;\n\nfn main() {\n}\n' },
    `examples/tour/src/main.rt: lacks the line "mod routes;" of a new project at its place, ${followRemedy}`,
  );

  itTells(
    'names a replaced line that a new project has no longer',
    { ...newFiles, 'src/routes.rt': 'use crate::pages::show_home;\n\nroutes.get("/", show_home);\n' },
    tourFiles,
    'examples/tour/src/routes.rt: a new project has no longer the line "use rattlebell__rattlevel::auth::{Csrf, ' +
      `Sessions};", which scripts/check-tour.mjs names as replaced, ${followRemedy}`,
  );

  itTells(
    'names a file of its lists that a new project has no longer',
    leaveOut(newFiles, 'src/pages.rt'),
    tourFiles,
    'examples/tour/src/pages.rt: a new project has no longer this file, which scripts/check-tour.mjs names, ' +
      followRemedy,
  );

  it('writes the untouched files alone with --write, and judges the others all the same', async () =>
  {
    const project = { ...newFiles, 'src/site.rt': 'struct Site;\n', 'src/pages.rt': 'SitePage = "site";\n' };
    const show = 'cd examples/tour; cat public/site.css src/site.rt views/home.html src/pages.rt; ls -A';
    const run = await runCheck(
      project,
      { ...tourFiles, 'public/site.css': '' },
      `node scripts/check-tour.mjs bin/rattlevel --write; ${show}`,
    );
    const lackingLine = 'lacks the line "SitePage = "site";" of a new project at its place';

    assert.deepEqual(run, {
      status: 0,
      stdout: [
        newFiles['public/site.css'],
        'struct Site;\n',
        tourFiles['views/home.html'],
        tourFiles['src/pages.rt'],
        'public\nrattlebell.json\nsrc\nviews\n',
      ].join(''),
      stderr: `examples/tour/src/pages.rt: ${lackingLine}, ${followRemedy}\n`,
    });
  });

  it('refuses an option that it does not know', async () =>
  {
    const { status, stderr } = await runCheck(newFiles, tourFiles, 'node scripts/check-tour.mjs bin/rattlevel --wirte');

    assert.equal(status, 1);
    assert.match(stderr, /usage: node scripts\/check-tour\.mjs <rattlevel> \[--write\]$/mu);
  });
});
