import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { readFiles, reportFaults, root } from './root-check.mjs';

const givingPackage = 'packages/rattlevel';
const callingFolder = 'examples/tour/src';
const corePrefix = 'rattlebell__rattlevel_';

// A comment up to the end of its line. A `//` within a word, as in the text of an address, starts none.
const commentPattern = /(?:^|(?<=\s))\/\/.*$/gmu;
// What a module shows: a module, a name, a group of names, or everything below a path. Its attributes stand before it.
const shownPattern =
  /^((?:#\[[^\]]*\]\s*)*)pub (?:mod (\w+)|use (\w+(?:::\w+)*)(?:::(?:\{(\s*\w+(?:,\s*\w+)*,?\s*)\}|(\*)))?);/gmu;
const publicLinePattern = /^pub .*$/gmu;
const macroPattern = /^((?:#\[[^\]]*\]\s*)+)macro_rules! (\w+)/gmu;

const isHidden = (attributes) => attributes.includes('#[doc(hidden)]');

// The names that a text shows, each with the path it comes from, which is empty for a whole crate. The name `*` is
// everything below that path.
const readShown = (text) =>
  [...text.matchAll(shownPattern)].flatMap(([, attributes, module, path, group, star]) =>
  {
    const isHiddenItem = isHidden(attributes);

    if (module !== undefined)
    {
      return [{ path: 'crate', name: module, isHidden: isHiddenItem }];
    }

    if (group !== undefined || star !== undefined)
    {
      const names = star === undefined ? group.split(',').map((name) => name.trim()) : [star];

      return names.filter((name) => name !== '').map((name) => ({ path, name, isHidden: isHiddenItem }));
    }

    const parts = path.split('::');

    return [{ path: parts.slice(0, -1).join('::'), name: parts.at(-1), isHidden: isHiddenItem }];
  });

// The public lines that readShown does not read, such as one that gives a name on under another one.
const findUnreadLines = (text) =>
{
  const readStarts = new Set(
    [...text.matchAll(shownPattern)].map((match) => match.index + match[1].length),
  );

  return [...text.matchAll(publicLinePattern)].filter((match) => !readStarts.has(match.index)).map((match) => match[0]);
};

const readUncommentedFiles = (patterns) =>
  readFiles(patterns).map(({ file, text }) => ({ file, text: text.replaceAll(commentPattern, '') }));

// The macros for an application that the sources declare, each with its file.
const readMacros = (sources) =>
  sources.flatMap(({ file, text }) =>
    [...text.matchAll(macroPattern)]
      .filter(([, attributes]) => attributes.includes('#[macro_export]') && !isHidden(attributes))
      .map(([, attributes, name]) => ({ file, name, isDerive: attributes.includes('#[macro_derive') })),
  );

const isCalled = ({ name, isDerive }, text) =>
  (isDerive ? new RegExp(`#\\[derive\\([^)]*\\b${name}\\b`, 'u') : new RegExp(`\\b${name}!`, 'u')).test(text);

// The core packages by the names of their crates: those that packages/rattlevel lists.
const findCoreCrates = () =>
{
  const { dependencies } = JSON.parse(readFileSync(join(root, givingPackage, 'rattlebell.json'), 'utf8'));

  return Object.keys(dependencies).filter((name) => name.startsWith(corePrefix));
};

// What an application can take of a core package: the names of its src/lib.rt, and its macros, which stand at the root
// of its crate wherever they are declared. Of what src/lib.rt shows it leaves out another core package and the names of
// one, since these stand in the list of that one.
const readCorePackage = (crates, crate) =>
{
  const folder = `packages/${crate.slice('rattlebell__'.length)}/src`;
  const isOfAnotherCore = ({ path, name }) => crates.includes(path.split('::')[0]) || crates.includes(name);
  const roots = readUncommentedFiles(`${folder}/lib.rt`);
  const macros = readMacros(readUncommentedFiles(`${folder}/**/*.rt`));
  const shown = roots.flatMap(({ file, text }) =>
    readShown(text)
      .filter((item) => !item.isHidden && !isOfAnotherCore(item))
      .map(({ path, name }) => ({ file, name, isWholeCrate: path === '' })),
  );

  return { crate, roots, macros, items: [...shown, ...macros] };
};

// The names that the modules give on, each as `<crate>::<name>`, with a star as every name of its package.
const findGivenNames = (modules, corePackages) =>
  new Set(
    modules
      .flatMap(({ text }) => readShown(text))
      .flatMap(({ path, name }) =>
        name === '*'
          ? (corePackages.find(({ crate }) => crate === path)?.items ?? []).map((item) => `${path}::${item.name}`)
          : [`${path}::${name}`],
      ),
  );

const findUnreadFaults = (sources) =>
  sources.flatMap(({ file, text }) =>
    findUnreadLines(text).map((line) => `${file}: this check does not read the line "${line}"`),
  );

// The files of rattlevel whose names an application reaches, which are src/lib.rt and the modules it shows, and the
// files beside them that it does not show.
const readGivingModules = () =>
{
  const rootFile = `${givingPackage}/src/lib.rt`;
  const files = readUncommentedFiles(`${givingPackage}/src/*.rt`);
  const shownModules = files
    .filter(({ file }) => file === rootFile)
    .flatMap(({ text }) => readShown(text))
    .filter(({ path }) => path === 'crate')
    .map(({ name }) => `${givingPackage}/src/${name}.rt`);
  const reachedFiles = [rootFile, ...shownModules];

  return {
    modules: files.filter(({ file }) => reachedFiles.includes(file)),
    unshownFiles: files.map(({ file }) => file).filter((file) => !reachedFiles.includes(file)),
  };
};

const findUnshownFaults = (unshownFiles) =>
  unshownFiles.map(
    (file) =>
      `${file}: ${givingPackage}/src/lib.rt has no line "pub mod ${basename(file, '.rt')};", ` +
      'so no application reaches this module',
  );

const findGivenOnFaults = () =>
{
  const crates = findCoreCrates();
  const corePackages = crates.map((crate) => readCorePackage(crates, crate));
  const { modules, unshownFiles } = readGivingModules();
  const givenNames = findGivenNames(modules, corePackages);
  const callingText = readUncommentedFiles(`${callingFolder}/**/*.rt`).map(({ text }) => text).join('\n');

  const packageFaults = corePackages.flatMap(({ crate, roots, macros, items }) =>
  {
    // A whole crate is the same one whichever core package gives it on.
    const isGiven = ({ name, isWholeCrate }) =>
      (isWholeCrate ? crates : [crate]).some((giver) => givenNames.has(`${giver}::${name}`));

    return [
      ...findUnreadFaults(roots),
      ...items
        .filter((item) => !isGiven(item))
        .map(({ file, name }) => `${file}: shows ${name}, which no module of ${givingPackage} gives on`),
      ...macros
        .filter((macro) => !isCalled(macro, callingText))
        .map(({ file, name }) => `${file}: declares the macro ${name}, which nothing in ${callingFolder} calls`),
    ];
  });

  return [...findUnreadFaults(modules), ...findUnshownFaults(unshownFiles), ...packageFaults];
};

reportFaults(findGivenOnFaults());
