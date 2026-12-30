import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { withTestScript } from './release/test-repository.mjs';

const program = 'packages/rattlevel/bins/rattlevel';
const startersFile = `${program}/src/new/starters.rt`;
const versionsFile = `${program}/src/new/versions.rt`;

const buildManifest = (name, version) => ({
  [`packages/${name}/rattlebell.json`]: `{ "name": "rattlebell__${name}", "version": "${version}" }\n`,
});

// Neither module is written yet.
const files = {
  ...buildManifest('rattlevel', '0.1.1'),
  ...buildManifest('rattlevel_mysql', '0.2.0'),
  ...buildManifest('rattlevel_postgres', '0.1.0'),
  ...buildManifest('rattlevel_sqlite', '0.12.3'),
  ...buildManifest('rattlevel_view', '1.4.2'),
  'tests/rattlebell.json': '{ "rattle": "rattle-foundation@0.1.0" }\n',
  [`${program}/starters/README.md`]: 'No layer.\n',
  [`${program}/starters/templates_plain/views/home.html`]: '<p class="lead">\\</p>\n',
  [`${program}/starters/common/src/main.rt`]: 'mod routes;\nmod inner {}\n',
  [`${program}/starters/common/.gitignore`]: '/.env\n',
  // What a developer leaves there, who worked in the layer.
  '.gitignore': 'node_modules/\n',
  [`${program}/starters/common/node_modules/left.js`]: 'left\n',
  [startersFile]: '',
  [versionsFile]: '',
};

const runWithFiles = (command) => withTestScript(files, ['bash', '-ec', command]);

const tellBehind = (...behindFiles) => ({
  status: 1,
  stdout: '',
  stderr: behindFiles.map((file) => `${file}: is behind its source, so run node scripts/write-starters.mjs\n`).join(''),
});

describe('write-starters.mjs', () =>
{
  it('writes each layer as a function, with no text that the verified build takes for a module', async () =>
  {
    const run = await runWithFiles(`node scripts/write-starters.mjs; cat ${startersFile}`);

    assert.deepEqual(run, {
      status: 0,
      stdout: `#![dialect(Rust)]

//! The layers of a new project, written by \`scripts/write-starters.mjs\` from the files of \`starters/<layer>/\`.
//! \`starters/README.md\` says what a layer gives.

/// It is a function, since the verified build takes no constant with a text as long as that of a lockfile.
pub type Layer = fn() -> Vec<File>;

pub struct File {
    /// Below the folder of the project.
    pub path: &'static str,
    pub text: &'static str,
}

pub fn common() -> Vec<File> {
    Vec::from([
        File {
            path: ".gitignore",
            text: "/.env
",
        },
        File {
            path: "src/main.rt",
            text: "mod\\x20routes;
mod inner {}
",
        },
    ])
}

pub fn templates_plain() -> Vec<File> {
    Vec::from([
        File {
            path: "views/home.html",
            text: "<p class=\\"lead\\">\\\\</p>
",
        },
    ])
}
`,
      stderr: '',
    });
  });

  it('writes the compiler, and the range of each package, which starts for rattlevel at its very version', async () =>
  {
    const run = await runWithFiles(`node scripts/write-starters.mjs; grep '^pub const' ${versionsFile}`);

    assert.deepEqual(run, {
      status: 0,
      stdout: `pub const COMPILER: &str = "rattle-foundation@0.1.0";
pub const RATTLEVEL: Package = Package { name: "rattlebell__rattlevel", range: "^0.1.1" };
pub const RATTLEVEL_MYSQL: Package = Package { name: "rattlebell__rattlevel_mysql", range: "^0.2.0" };
pub const RATTLEVEL_POSTGRES: Package = Package { name: "rattlebell__rattlevel_postgres", range: "^0.1.0" };
pub const RATTLEVEL_SQLITE: Package = Package { name: "rattlebell__rattlevel_sqlite", range: "^0.12.0" };
pub const RATTLEVEL_VIEW: Package = Package { name: "rattlebell__rattlevel_view", range: "^1.4.0" };
`,
      stderr: '',
    });
  });

  it('names each module that is behind with --check, and writes none', async () =>
  {
    const run = await runWithFiles(`node scripts/write-starters.mjs --check || { cat ${startersFile}; exit 1; }`);

    assert.deepEqual(run, tellBehind(startersFile, versionsFile));
  });

  it('refuses an option that it does not know, and writes nothing', async () =>
  {
    const { status, stdout, stderr } = await runWithFiles(
      `node scripts/write-starters.mjs --chekc || { cat ${startersFile} ${versionsFile}; exit 1; }`,
    );

    assert.deepEqual({ status, stdout }, { status: 1, stdout: '' });
    assert.match(stderr, /usage: node scripts\/write-starters\.mjs \[--check\]$/mu);
  });

  it('passes with --check what it wrote', async () =>
  {
    const run = await runWithFiles('node scripts/write-starters.mjs; node scripts/write-starters.mjs --check');

    assert.deepEqual(run, { status: 0, stdout: '', stderr: '' });
  });

  it('names the module of the layers alone once a file of one is gone', async () =>
  {
    const run = await runWithFiles(
      `node scripts/write-starters.mjs; rm ${program}/starters/common/.gitignore
node scripts/write-starters.mjs --check`,
    );

    assert.deepEqual(run, tellBehind(startersFile));
  });

  const checkWithVersion = (name, version) =>
    runWithFiles(
      `node scripts/write-starters.mjs
echo '{ "name": "rattlebell__${name}", "version": "${version}" }' > packages/${name}/rattlebell.json
node scripts/write-starters.mjs --check`,
    );

  it('names the module of the versions alone once a package has a new minor version', async () =>
  {
    assert.deepEqual(await checkWithVersion('rattlevel_view', '1.5.0'), tellBehind(versionsFile));
  });

  it('names it for a new patch version of rattlevel, and of no other package', async () =>
  {
    assert.deepEqual(await checkWithVersion('rattlevel', '0.1.2'), tellBehind(versionsFile));
    assert.deepEqual(await checkWithVersion('rattlevel_view', '1.4.3'), { status: 0, stdout: '', stderr: '' });
  });
});
