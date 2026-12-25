import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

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

const readFiles = (root, pattern) =>
  globSync(pattern, { cwd: root })
    .sort()
    .map((file) => ({ file, text: readFileSync(join(root, file), 'utf8').replaceAll(commentPattern, '') }));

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
const findCoreCrates = (root) =>
{
  const { dependencies } = JSON.parse(readFileSync(join(root, givingPackage, 'rattlebell.json'), 'utf8'));

  return Object.keys(dependencies).filter((name) => name.startsWith(corePrefix));
};

// What an application can take of a core package: the names of its src/lib.rt, and its macros, which stand at the root
// of its crate wherever they are declared. Of what src/lib.rt shows it leaves out another core package and the names of
// one, since these stand in the list of that one.
const readCorePackage = (root, crates, crate) =>
{
  const folder = `packages/${crate.slice('rattlebell__'.length)}/src`;
  const isOfAnotherCore = ({ path, name }) => crates.includes(path.split('::')[0]) || crates.includes(name);
  const roots = readFiles(root, `${folder}/lib.rt`);
  const macros = readMacros(readFiles(root, `${folder}/**/*.rt`));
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

const findGivenOnFaults = (root) =>
{
  const crates = findCoreCrates(root);
  const corePackages = crates.map((crate) => readCorePackage(root, crates, crate));
  const modules = readFiles(root, `${givingPackage}/src/*.rt`);
  const givenNames = findGivenNames(modules, corePackages);
  const callingText = readFiles(root, `${callingFolder}/**/*.rt`).map(({ text }) => text).join('\n');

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

  return [...findUnreadFaults(modules), ...packageFaults];
};

const checkGivenOn = () =>
{
  if (process.argv.length !== 3)
  {
    console.error('check-given-on.mjs: usage: node scripts/check-given-on.mjs <root>, the root of the checkout');
    process.exitCode = 1;

    return;
  }

  const faults = findGivenOnFaults(process.argv[2]);

  for (const fault of faults)
  {
    console.error(fault);
  }

  if (faults.length > 0)
  {
    process.exitCode = 1;
  }
};

checkGivenOn();
