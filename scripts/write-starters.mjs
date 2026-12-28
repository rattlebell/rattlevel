import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';

import { reportFaults, root } from './root-check.mjs';

// Writes the modules of the program rattlevel that hold the layers of a new project and the versions it depends on:
//
//   node scripts/write-starters.mjs [--check]
//
// With --check it writes nothing, and names each module that is behind its source.

const program = 'packages/rattlevel/bins/rattlevel';
const modulesFolder = `${program}/src/new/starters`;
// What a new project can depend on.
const packageNames = ['rattlevel', 'rattlevel_mysql', 'rattlevel_postgres', 'rattlevel_sqlite', 'rattlevel_view'];

const read = (file) => readFileSync(join(root, file), 'utf8');

// The text as a literal of Rattle. `mod name;` in a literal counts as a module that the verified build did not follow,
// as "The verified build" in CONTRIBUTING.md says, so the space of it is escaped.
const toLiteral = (text) => `"${text.replace(/[\\"]/gu, String.raw`\$&`).replace(/\bmod (?=\w+;)/gu, String.raw`mod\x20`)}"`;

const listLayers = () =>
  readdirSync(join(root, program, 'starters'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

const listLayerFiles = (layer) =>
{
  const folder = join(root, program, 'starters', layer);

  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)))
    .sort();
};

const buildLayerModule = (layer) =>
{
  const files = listLayerFiles(layer);
  const entries = files.map(
    (file) => `    File {
        path: "${file}",
        text: ${toLiteral(read(`${program}/starters/${layer}/${file}`))},
    },
`,
  );

  return `#![dialect(Rust)]

//! The files of \`starters/${layer}/\`, written by \`scripts/write-starters.mjs\`.

use crate::new::starters::File;

pub const FILES: [File; ${files.length}] = [
${entries.join('')}];
`;
};

// The range of the versions that hold the API of this one: under 0.x a minor version may break it.
const toRange = (version) => `^${version.split('.').slice(0, 2).join('.')}.0`;

const buildVersionsModule = () =>
{
  const packages = packageNames.map((name) =>
  {
    const manifest = JSON.parse(read(`packages/${name}/rattlebell.json`));

    return `pub const ${name.toUpperCase()}: Package = Package { name: "${manifest.name}", range: "${toRange(manifest.version)}" };\n`;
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

const buildModules = () =>
  new Map([
    [`${program}/src/new/versions.rt`, buildVersionsModule()],
    ...listLayers().map((layer) => [`${modulesFolder}/${layer}.rt`, buildLayerModule(layer)]),
  ]);

// The modules of layers that are gone.
const listLeftModules = (modules) =>
  (existsSync(join(root, modulesFolder)) ? readdirSync(join(root, modulesFolder)) : [])
    .map((name) => `${modulesFolder}/${basename(name)}`)
    .filter((file) => !modules.has(file));

const modules = buildModules();
const behindFiles = [...modules]
  .filter(([file, text]) => !existsSync(join(root, file)) || read(file) !== text)
  .map(([file]) => file);
const leftFiles = listLeftModules(modules);

if (process.argv[2] === '--check')
{
  reportFaults(
    [...behindFiles, ...leftFiles].map((file) => `${file}: is behind its source, so run node scripts/write-starters.mjs`),
  );
}
else
{
  for (const file of behindFiles)
  {
    writeFileSync(join(root, file), modules.get(file));
  }

  for (const file of leftFiles)
  {
    rmSync(join(root, file));
  }
}
