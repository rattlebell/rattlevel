import { dirname } from 'node:path';

import { readFiles, reportFaults } from './root-check.mjs';

// The forms of a use line with braces that name several modules: a group at its top, or a group that holds a path.
const bracedSeveralPattern = /\buse crate::(?:\{|[\w:]*\{[^}]*::)/u;
// A path below `crate`. A `$crate::` path of a macro is left out: it is read where the macro is expanded, which this
// scan does not follow.
const cratePathPattern = /(?<!\$)\bcrate::((?:\w+::)+(?:\w+|\*)?|\w+|\*)/gu;
// A group of names below a path, such as `crate::r::{a, B}`. Nested groups are refused by bracedSeveralPattern.
const groupedNamesPattern = /(?<!\$)\bcrate::([\w:]*?)::\{([^{}]*)\}/gu;
// What `unsafe` opens in code, so that a comment may hold the word.
const unsafeUsePattern = /\bunsafe\s*(?:[{(]|fn\b|impl\b|trait\b|extern\b)/u;
// The two starts of a path that name no module file: that of the parent, and the crate under another name.
const unreadStartPattern = /\bsuper::|(?<=\buse )crate(?= as\b)/u;
// A child module, which the module that lists it names by a line of its own.
const childPattern = /^(?:pub(?:\([^)]*\))? )?mod (\w+);/gmu;
// An item that a module declares. It starts at column 0, since one inside an `impl` or a block is none of the module.
const declaredItemPattern =
  /^(?:pub(?:\(.*?\))? |async |const |unsafe )*(?:fn|struct|enum|union|trait|type|const|static|macro_rules!) (\w+)/gmu;
// A macro that its module puts at the root of the crate, with the attributes and comments between.
const exportedMacroPattern = /^#\[macro_export\]\s+(?:(?:#\[[^\]]*\]|\/\/.*)\s+)*macro_rules! (\w+)/gmu;

// The folder of the sources of the package that a module file belongs to, such as packages/hex/src.
const getSourceFolder = (file) => file.split('/').slice(0, 3).join('/');

// The module file that declares each exported macro, by the source folder of its package and its name.
const findMacroFiles = (textsByFile) =>
  new Map(
    [...textsByFile].flatMap(([file, text]) =>
      [...text.matchAll(exportedMacroPattern)].map((match) => [`${getSourceFolder(file)}/${match[1]}`, file]),
    ),
  );

// The file of the module that a path below `crate` lies in: the longest start of the path that is a module file.
// Undefined when no start is one, as for a name that src/lib.rt gives on from another module.
const findModuleFile = (textsByFile, source, path) =>
{
  const names = path.split('::');

  while (names.length > 0 && !textsByFile.has(`${source}/${names.join('/')}.rt`))
  {
    names.pop();
  }

  return names.length > 0 ? `${source}/${names.join('/')}.rt` : undefined;
};

const findDeclaredNames = (text) => [...text.matchAll(declaredItemPattern)].map((match) => match[1]);

// The first word of each item of a group of names: `a` for `a`, and `B` for `B as C`.
const findGroupItemNames = (group) => group.split(',').map((item) => item.trim().split(/\s+/u)[0]);

// The faults of one module file, and the module files that it uses: those that its paths name, and those it lists.
const judgeModuleFile = (textsByFile, macroFiles, file, text) =>
{
  const source = getSourceFolder(file);
  const moduleFileOf = (path) => findModuleFile(textsByFile, source, path);
  // One name can be a module and a macro at once, and then a path of it uses the files of both.
  const usedFilesOf = (path) =>
    [moduleFileOf(path), macroFiles.get(`${source}/${path}`)].filter((usedFile) => usedFile !== undefined);
  const paths = [...text.matchAll(cratePathPattern)].map((match) => match[1]);
  const isRootFile = file === `${source}/lib.rt`;
  const faults = [];

  if (!isRootFile && !/^#!\[dialect\(Rust\)\]\r?(?:\n|$)/u.test(text))
  {
    faults.push(`${file}: does not start with #![dialect(Rust)], which rule 1 asks of every module but src/lib.rt`);
  }

  if (unsafeUsePattern.test(text))
  {
    faults.push(`${file}: holds unsafe, which rule 6 forbids`);
  }

  if (bracedSeveralPattern.test(text))
  {
    faults.push(`${file}: names several modules in one use line, where rule 10 asks for a line each`);
  }

  for (const path of paths)
  {
    if (usedFilesOf(path).length === 0)
    {
      faults.push(`${file}: names crate::${path}, where rule 10 asks for the path of a module`);
    }
  }

  const unreadStart = text.match(unreadStartPattern);

  if (unreadStart !== null)
  {
    faults.push(`${file}: names ${unreadStart[0]}, where rule 10 asks for the path of a module`);
  }

  // The module that lists this one stands beside its folder. The graph leaves out the edge to it, so a path through it
  // to anything but an item of its own would hide a use. A file at the top of src has no such module, and no path
  // lies in it.
  const lister = `${dirname(file)}.rt`;
  const listerPath = lister.slice(source.length + 1, -'.rt'.length).split('/').join('::');
  const pathsThroughLister = [
    ...paths
      .filter((path) => moduleFileOf(path) === lister)
      .map((path) => path.split('::').slice(0, listerPath.split('::').length + 1).join('::')),
    ...[...text.matchAll(groupedNamesPattern)]
      .filter((match) => match[1] === listerPath)
      .flatMap((match) => findGroupItemNames(match[2]).map((name) => `${listerPath}::${name}`)),
  ];
  // The empty name is the path before a group, whose items are judged each, and what follows the last comma of one.
  const acceptedNames = ['', ...findDeclaredNames(textsByFile.get(lister) ?? '')];
  const acceptedPaths = acceptedNames.map((name) => `${listerPath}::${name}`);

  for (const path of pathsThroughLister.filter((candidate) => !acceptedPaths.includes(candidate)))
  {
    faults.push(
      `${file}: names crate::${path}, ` +
        `where rule 10 asks for an item that crate::${listerPath} declares itself, or for the path of another module`,
    );
  }

  // A module uses each child it lists, since it can give on what that child holds. The root lists no child here.
  const listedFiles = isRootFile
    ? []
    : [...text.matchAll(childPattern)].map((match) => `${file.slice(0, -'.rt'.length)}/${match[1]}.rt`);

  return { faults, usedFiles: [...paths.flatMap(usedFilesOf), ...listedFiles] };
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

// The faults of the modules of the packages, in the order of their files, circles last.
const findModuleFaults = () =>
{
  const textsByFile = new Map(readFiles('packages/*/src/**/*.rt').map(({ file, text }) => [file, text]));
  const macroFiles = findMacroFiles(textsByFile);
  const judgements = [...textsByFile].map(([file, text]) => ({
    file,
    ...judgeModuleFile(textsByFile, macroFiles, file, text),
  }));
  const usedBy = new Map(
    judgements.map(({ file, usedFiles }) => [file, usedFiles.filter((moduleFile) => isJudgedUse(file, moduleFile))]),
  );

  return [...judgements.flatMap(({ faults }) => faults), ...findCircleFaults(usedBy)];
};

reportFaults(findModuleFaults());
