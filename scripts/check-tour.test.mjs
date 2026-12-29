import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { withTestScript } from './release/test-repository.mjs';
import { itJudgesFiles } from './test-root-check.mjs';

// A rattlevel that writes the files of the folder new-project as the project.
const rattlevel = `#!/usr/bin/env bash
set -eu
[ "$*" = "new tour --frontend templates --styles plain --database sqlite" ]
cp -R "$(dirname "$0")/../new-project" tour
`;

const newManifest = {
  name: 'tour',
  description: 'An application.',
  license: 'LicenseRef-Proprietary',
  private: true,
  scripts: { make: 'bell run rattlevel make' },
  dependencies: { rattlebell__rattlevel: '^0.1.0', rattlebell__rattlevel_view: '^0.1.0' },
};

const tourManifest = {
  ...newManifest,
  description: 'An example.',
  license: 'Apache-2.0',
  dependencies: {
    rattlebell__rattlevel: { path: '../../packages/rattlevel' },
    rattlebell__rattlevel_mail: { path: '../../packages/rattlevel_mail' },
    rattlebell__rattlevel_view: { path: '../../packages/rattlevel_view' },
  },
};

// Each file that the script names, and one that it does not.
const newFiles = {
  '.env': 'APP_KEY=drawn\n',
  '.env.example': 'APP_KEY=\nDATABASE_URL=sqlite:tour.db\n',
  'rattlebell.json': JSON.stringify(newManifest),
  'public/site.css': 'main {\n  margin: auto;\n}\n',
  'src/checks.rt': 'use rattlebell__rattlevel::testing::Client;\n\ncheck_home();\n',
  'src/main.rt': 'mod checks;\nmod routes;\n\nfn main() {\n}\n',
  'src/migrations.rt': 'fn migrations() {\n    vec![\n        create_users(),\n    ]\n}\n',
  'src/pages.rt': 'HomePage = "home";\n',
  'src/routes.rt': 'use crate::pages::show_home;\n\nroutes.get("/", show_home);\n',
  'views/home.html': '<h1>tour</h1>\n',
};

// The tour with lines of its own, and with others in the place of those that the script names.
const tourFiles = {
  '.env.example': 'APP_KEY=\nDATABASE_URL=sqlite:tour.db\nMAIL_FROM=tour@example.com\n',
  'public/site.css': newFiles['public/site.css'],
  'rattlebell.json': JSON.stringify(tourManifest),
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

// A checkout with this tour, and a rattlevel that writes this project.
const buildCheckout = (project, tour) => ({
  'bin/rattlevel': rattlevel,
  ...placeBelow('new-project', project),
  ...placeBelow('examples/tour', tour),
});

const runCommand = (project, tour, command) => withTestScript(buildCheckout(project, tour), ['bash', '-c', command]);

const writeRemedy = 'so run node scripts/check-tour.mjs <rattlevel> --write';
const followRemedy = 'so the tour has to follow, and with it the block of the guide in packages/rattlevel/README.md';
const manifestRemedy = 'so the tour has to follow by hand';

const itJudges = (name, project, tour, faultLines) =>
  itJudgesFiles('check-tour.mjs', name, buildCheckout(project, tour), faultLines, ['bin/rattlevel']);

// The tour with this manifest beside a new project with that of newFiles.
const itJudgesManifest = (name, manifest, faultLines) =>
  itJudges(name, newFiles, { ...tourFiles, 'rattlebell.json': JSON.stringify(manifest) }, faultLines);

describe('check-tour.mjs', () =>
{
  itJudges(
    'accepts a tour that adds lines, files, and a dependency, and replaces the lines and the page that it may',
    newFiles,
    tourFiles,
    [],
  );

  itJudges(
    'names the first line that an untouched file lacks',
    newFiles,
    { ...tourFiles, 'public/site.css': 'main {\n  margin: 0;\n' },
    [`examples/tour/public/site.css: lacks the line "  margin: auto;" of a new project at line 2, ${writeRemedy}`],
  );

  itJudges(
    'names an untouched file that holds more than the new one',
    newFiles,
    { ...tourFiles, 'public/site.css': `${newFiles['public/site.css']}body {}\n` },
    [`examples/tour/public/site.css: goes on behind line 3, where a new project ends, ${writeRemedy}`],
  );

  itJudges(
    'names an untouched file that goes on where the new one ends without a line break',
    { ...newFiles, 'public/site.css': 'main {}' },
    { ...tourFiles, 'public/site.css': 'main {}\nbody {}\n' },
    [`examples/tour/public/site.css: goes on behind line 1, where a new project ends, ${writeRemedy}`],
  );

  itJudges(
    'names each file that the tour lacks, but for those that it does not compare',
    newFiles,
    leaveOut(tourFiles, 'public/site.css', 'rattlebell.json', 'src/pages.rt', 'views/home.html'),
    [
      `examples/tour/public/site.css: is missing, and a new project has it, ${writeRemedy}`,
      `examples/tour/rattlebell.json: is missing, and a new project has it, ${manifestRemedy}`,
      `examples/tour/src/pages.rt: is missing, and a new project has it, ${followRemedy}`,
    ],
  );

  itJudges(
    'names the first new line that a file which the guide adds to lacks',
    { ...newFiles, 'src/main.rt': 'mod checks;\nmod routes;\nmod site;\nmod jobs;\n\nfn main() {\n}\n' },
    tourFiles,
    [`examples/tour/src/main.rt: lacks the line "mod site;" of a new project at its place, ${followRemedy}`],
  );

  itJudges(
    'names a new line that the example of the settings lacks',
    { ...newFiles, '.env.example': 'APP_KEY=\nAPP_URL=\nDATABASE_URL=sqlite:tour.db\n' },
    tourFiles,
    [`examples/tour/.env.example: lacks the line "APP_URL=" of a new project at its place, ${followRemedy}`],
  );

  itJudges(
    'names a line that stands in another order',
    newFiles,
    { ...tourFiles, 'src/main.rt': 'mod routes;\nmod checks;\n\nfn main() {\n}\n' },
    [`examples/tour/src/main.rt: lacks the line "mod routes;" of a new project at its place, ${followRemedy}`],
  );

  itJudges(
    'names a replaced line that a new project has no longer',
    { ...newFiles, 'src/routes.rt': 'use crate::pages;\n\nroutes.get("/", show_home);\n' },
    { ...tourFiles, 'src/routes.rt': 'use crate::pages;\n\nroutes.get("/", show_home);\n' },
    [
      'examples/tour/src/routes.rt: a new project has no longer the line "use crate::pages::show_home;", which ' +
        `scripts/check-tour.mjs names as replaced, ${followRemedy}`,
    ],
  );

  itJudges(
    'names each file it knows by name that a new project has no longer',
    leaveOut(newFiles, 'src/pages.rt', 'views/home.html'),
    tourFiles,
    ['src/pages.rt', 'views/home.html'].map((file) =>
      `examples/tour/${file}: a new project has no longer this file, which scripts/check-tour.mjs names, ` +
      followRemedy),
  );

  itJudgesManifest(
    'names each key of the manifest that differs, is missing, or stands in the tour alone',
    { ...tourManifest, private: undefined, scripts: { make: 'make' }, version: '0.0.0' },
    [
      `examples/tour/rattlebell.json: "private" is missing, and in a new project true, ${manifestRemedy}`,
      'examples/tour/rattlebell.json: "scripts" is {"make":"make"}, and in a new project ' +
        `{"make":"bell run rattlevel make"}, ${manifestRemedy}`,
      `examples/tour/rattlebell.json: "version" is "0.0.0", and in a new project missing, ${manifestRemedy}`,
    ],
  );

  itJudgesManifest(
    'names a dependency of a new project that the tour lacks',
    { ...tourManifest, dependencies: { rattlebell__rattlevel: { path: '../../packages/rattlevel' } } },
    [
      'examples/tour/rattlebell.json: lacks the dependency "rattlebell__rattlevel_view" of a new project, ' +
        manifestRemedy,
    ],
  );

  it('writes the untouched files alone with --write, and judges the others all the same', async () =>
  {
    const project = { ...newFiles, 'src/site.rt': 'struct Site;\n', 'src/pages.rt': 'SitePage = "site";\n' };
    const files = 'public/site.css src/site.rt views/home.html src/pages.rt .env.example rattlebell.json';
    const run = await runCommand(
      project,
      { ...tourFiles, 'public/site.css': '' },
      `node scripts/check-tour.mjs bin/rattlevel --write; cd examples/tour; cat ${files}; ls -A`,
    );
    const lackingLine = 'lacks the line "SitePage = "site";" of a new project at its place';

    assert.deepEqual(run, {
      status: 0,
      stdout: [
        newFiles['public/site.css'],
        'struct Site;\n',
        tourFiles['views/home.html'],
        tourFiles['src/pages.rt'],
        tourFiles['.env.example'],
        tourFiles['rattlebell.json'],
        '.env.example\npublic\nrattlebell.json\nsrc\nviews\n',
      ].join(''),
      stderr: `examples/tour/src/pages.rt: ${lackingLine}, ${followRemedy}\n`,
    });
  });

  it('refuses an option that it does not know', async () =>
  {
    const { status, stderr } = await runCommand(
      newFiles,
      tourFiles,
      'node scripts/check-tour.mjs bin/rattlevel --wirte',
    );

    assert.equal(status, 1);
    assert.match(stderr, /usage: node scripts\/check-tour\.mjs <rattlevel> \[--write\]$/mu);
  });
});
