import { globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

// The forms of a use line with braces that name several modules: a group at its top, or a group that holds a path.
const bracedSeveralPattern = /\buse crate::(?:\{|[\w:]*\{[^}]*::)/u;
// A path below `crate`. A `$crate::` path of a macro is left out: it is read where the macro is expanded, which this
// scan does not follow.
const cratePathPattern = /(?<!\$)\bcrate::([\w:]+)/gu;
// A group of names below a path, such as `crate::r::{a, B}`. Nested groups are refused by bracedSeveralPattern.
const groupedNamesPattern = /crate::([\w:]*?)::\{([^{}]*)\}/gu;
const superPathPattern = /\bsuper::/u;
// A child module, which the module that lists it names by a line of its own.
const childPattern = /^(?:pub(?:\([^)]*\))? )?mod (\w+);/gmu;
// A use line that starts with a path of a child, such as `pub use p::P;`.
const childUsePattern = /^(?:pub(?:\([^)]*\))? )?use (\w+)::([^;]*);/gmu;

// The file of the module that a path below `crate` lies in: the longest start of the path that is a module file.
// Undefined when no start is one, as for a name that src/lib.rt gives on from another module.
const findModuleFile = (moduleFiles, source, path) =>
{
  const names = path.split('::');

  while (names.length > 0 && !moduleFiles.has(`${source}/${names.join('/')}.rt`))
  {
    names.pop();
  }

  return names.length > 0 ? `${source}/${names.join('/')}.rt` : undefined;
};

// The names that a module lists as a child, and those that it gives on from a child by a use line. A child reaches
// such a name only through the module that lists it, which leaves no edge to the module that holds the name.
const findChildNames = (text) =>
{
  const childNames = [...text.matchAll(childPattern)].map((match) => match[1]);
  const givenOn = [...text.matchAll(childUsePattern)]
    .filter((match) => childNames.includes(match[1]))
    .flatMap((match) => match[2].match(/\w+/gu) ?? []);

  return new Set([...childNames, ...givenOn]);
};

const formatThroughListerFault = (file, name) =>
  `${file}: names ${name} through the module that lists it, ` +
  'where rule 10 asks for the path of the module that holds it';

// The faults of one module file, and the module files that it uses: those that its paths name, and those it lists.
const judgeModuleFile = (moduleFiles, childNamesByFile, file, text) =>
{
  const source = file.split('/').slice(0, 3).join('/');
  const moduleFileOf = (path) => findModuleFile(moduleFiles, source, path);
  const paths = [...text.matchAll(cratePathPattern)].map((match) => match[1]);
  const faults = [];

  if (bracedSeveralPattern.test(text))
  {
    faults.push(`${file}: names several modules in one use line, where rule 10 asks for a line each`);
  }

  for (const path of paths)
  {
    if (moduleFileOf(path) === undefined)
    {
      faults.push(`${file}: names crate::${path}, where rule 10 asks for the path of a module`);
    }
  }

  if (superPathPattern.test(text))
  {
    faults.push(`${file}: names super::, where rule 10 asks for the path of a module`);
  }

  // By a `*` nobody can tell which names the module gives on from a child.
  for (const [, child, names] of text.matchAll(childUsePattern))
  {
    if (names.includes('*') && moduleFiles.has(`${file.slice(0, -'.rt'.length)}/${child}.rt`))
    {
      faults.push(`${file}: gives on ${child}::*, where rule 10 asks for each name`);
    }
  }

  // The module that lists this one, and the names that it lists or gives on from a child.
  const lister = `${dirname(file)}.rt`;
  const listerNames = childNamesByFile.get(lister) ?? new Set();
  const listerPath = lister.slice(source.length + 1, -'.rt'.length).split('/').join('::');
  const namesThroughLister = [
    ...paths
      .filter((path) => path.startsWith(`${listerPath}::`) && moduleFileOf(path) === lister)
      .map((path) => path.slice(listerPath.length + 2).split('::')[0]),
    ...[...text.matchAll(groupedNamesPattern)]
      .filter((match) => match[1] === listerPath)
      .flatMap((match) => match[2].split(',').map((item) => item.trim().split(/\s+/u)[0])),
  ];

  for (const name of namesThroughLister.filter((candidate) => listerNames.has(candidate)))
  {
    faults.push(formatThroughListerFault(file, name));
  }

  // A module uses each child it lists, since it can give on what that child holds. The root lists no child here.
  const isRootFile = file === `${source}/lib.rt`;
  const listedFiles = isRootFile
    ? []
    : [...text.matchAll(childPattern)].map((match) => `${file.slice(0, -'.rt'.length)}/${match[1]}.rt`);
  const pathFiles = paths.map(moduleFileOf).filter((moduleFile) => moduleFile !== undefined);

  return { faults, usedFiles: [...pathFiles, ...listedFiles] };
};

// A module may use the one that lists it, which stands beside its folder, so that edge is left out.
const isJudgedUse = (file, moduleFile) => moduleFile !== file && moduleFile !== `${dirname(file)}.rt`;

// The circles of the graph, each as the walk met it: its first module, the modules after it, and that one again.
const findCircleFaults = (usedBy) =>
{
  const faults = [];
  const finished = new Set();

  const walk = (file, trail) =>
  {
    if (trail.includes(file))
    {
      const circle = [...trail.slice(trail.indexOf(file)), file];

      faults.push(`${circle.join(' uses ')}, a circle, which rule 10 forbids`);

      return;
    }

    if (finished.has(file))
    {
      return;
    }

    for (const moduleFile of usedBy.get(file) ?? [])
    {
      walk(moduleFile, [...trail, file]);
    }

    finished.add(file);
  };

  for (const file of usedBy.keys())
  {
    walk(file, []);
  }

  return faults;
};

// The faults of the modules of the packages under the root, in the order of their files, circles last.
const findModuleFaults = (root) =>
{
  const textsByFile = new Map(
    globSync('packages/*/src/**/*.rt', { cwd: root })
      .sort()
      .map((file) => [file, readFileSync(join(root, file), 'utf8')]),
  );
  const moduleFiles = new Set(textsByFile.keys());
  const childNamesByFile = new Map([...textsByFile].map(([file, text]) => [file, findChildNames(text)]));
  const judgements = [...textsByFile].map(([file, text]) => ({
    file,
    ...judgeModuleFile(moduleFiles, childNamesByFile, file, text),
  }));
  const usedBy = new Map(
    judgements.map(({ file, usedFiles }) => [file, usedFiles.filter((moduleFile) => isJudgedUse(file, moduleFile))]),
  );

  return [...judgements.flatMap(({ faults }) => faults), ...findCircleFaults(usedBy)];
};

const checkModules = () =>
{
  if (process.argv.length !== 3)
  {
    console.error('check-modules.mjs: usage: node scripts/check-modules.mjs <root>, the root of the checkout');
    process.exitCode = 1;

    return;
  }

  const faults = findModuleFaults(process.argv[2]);

  for (const fault of faults)
  {
    console.error(fault);
  }

  if (faults.length > 0)
  {
    process.exitCode = 1;
  }
};

checkModules();
