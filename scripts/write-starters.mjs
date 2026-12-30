import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { readArguments, reportFaults, root } from './root-check.mjs';

// Writes the modules of the program rattlevel that hold the layers of a new project and the versions it depends on:
//
//   node scripts/write-starters.mjs [--check]
//
// With --check it writes nothing, and names each module that is behind its source.

const checkOption = '--check';
const program = 'packages/rattlevel/bins/rattlevel';
// What a new project can depend on.
const packageNames = ['rattlevel', 'rattlevel_mysql', 'rattlevel_postgres', 'rattlevel_sqlite', 'rattlevel_view'];

const read = (file) => readFileSync(join(root, file), 'utf8');

// The text as a literal of Rattle. `mod name;` in a literal counts as a module that the verified build did not follow,
// as "The verified build" in CONTRIBUTING.md says, so the space of it is escaped. In the call of a macro even that
// counts, so the layers are built without `vec!`.
const toLiteral = (text) => `"${text.replace(/[\\"]/gu, String.raw`\$&`).replace(/\bmod (?=\w+;)/gu, String.raw`mod\x20`)}"`;

const listLayers = () =>
  readdirSync(join(root, program, 'starters'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

// The files that git holds of the layer, or would add. What pnpm and Vite leave in one that somebody worked in is none.
const listLayerFiles = (layer) =>
{
  const folder = join(root, program, 'starters', layer);
  const output = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: folder,
    encoding: 'utf8',
  });

  return (
    output
      .split('\0')
      // The index holds a deleted file until the deletion is staged. Behind the last path stands an empty one.
      .filter((path) => path !== '' && existsSync(join(folder, path)))
      .sort()
  );
};

const buildLayer = (layer) =>
{
  const entries = listLayerFiles(layer).map(
    (file) => `        File {
            path: "${file}",
            text: ${toLiteral(read(`${program}/starters/${layer}/${file}`))},
        },
`,
  );

  return `
pub fn ${layer}() -> Vec<File> {
    Vec::from([
${entries.join('')}    ])
}
`;
};

const buildStartersModule = () => `#![dialect(Rust)]

//! The layers of a new project, written by \`scripts/write-starters.mjs\` from the files of \`starters/<layer>/\`.
//! \`starters/README.md\` says what a layer gives.

/// It is a function, since the verified build takes no constant with a text as long as that of a lockfile.
pub type Layer = fn() -> Vec<File>;

pub struct File {
    /// Below the folder of the project.
    pub path: &'static str,
    pub text: &'static str,
}
${listLayers().map(buildLayer).join('')}`;

// The program is a part of `rattlevel`, and what it writes may use what came with its very version. Of the others it
// uses only what the first version of the range has: one that needs a later patch has to start its range there.
const toRange = (name, version) =>
  name === 'rattlevel' ? `^${version}` : `^${version.split('.').slice(0, 2).join('.')}.0`;

const buildVersionsModule = () =>
{
  const packages = packageNames.map((name) =>
  {
    const manifest = JSON.parse(read(`packages/${name}/rattlebell.json`));

    return `pub const ${name.toUpperCase()}: Package = Package { name: "${manifest.name}", range: "${toRange(name, manifest.version)}" };\n`;
  });

  return `#![dialect(Rust)]

//! What a new project is built with, written by \`scripts/write-starters.mjs\` from the manifests of the repository.

#[derive(Clone, Copy)]
pub struct Package {
    pub name: &'static str,
    pub range: &'static str,
}

pub const COMPILER: &str = "${JSON.parse(read('tests/rattlebell.json')).rattle}";
${packages.join('')}`;
};

const { givenOptions } = readArguments([], [checkOption]);
const modules = [
  { file: `${program}/src/new/starters.rt`, text: buildStartersModule() },
  { file: `${program}/src/new/versions.rt`, text: buildVersionsModule() },
];

if (givenOptions.includes(checkOption))
{
  const behind = modules.filter(({ file, text }) => read(file) !== text);

  reportFaults(behind.map(({ file }) => `${file}: is behind its source, so run node scripts/write-starters.mjs`));
}
else
{
  for (const { file, text } of modules)
  {
    writeFileSync(join(root, file), text);
  }
}
