// Holds what `rattlevel new` writes, with the path of the program rattlevel as its argument. It writes a project of each
// choice into .new-projects of the root, which no commit holds, points it at the packages beside it, since a published
// one has no change of this checkout, builds it, runs its test, and asks its first page. Exit 0 is a pass.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { checkCases, endAfterPage, endByItself } from './programs.mjs';
import { reportFaults, root } from './root-check.mjs';

const [rattlevelArgument] = process.argv.slice(2);

if (rattlevelArgument === undefined)
{
  throw new Error('usage: node scripts/check-new-projects.mjs <rattlevel>');
}

const rattlevel = resolve(rattlevelArgument);
const projectsFolder = join(root, '.new-projects');
// Each choice has a project that has its name.
const choices = [
  { name: 'sqlite', options: ['--database', 'sqlite'] },
  { name: 'postgres', options: ['--database', 'postgres'] },
  { name: 'mysql', options: ['--database', 'mysql'] },
];

const run = (path, programArguments) => execFileSync(path, programArguments, { cwd: projectsFolder, stdio: 'inherit' });

// The ranges stay beside the paths, so bell holds the packages here to them.
const pointAtPackages = (projectFolder) =>
{
  const path = join(projectFolder, 'rattlebell.json');
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  const toDependency = ([name, range]) => [
    name,
    { path: `../../packages/${name.replace('rattlebell__', '')}`, version: range },
  ];

  manifest.dependencies = Object.fromEntries(Object.entries(manifest.dependencies).map(toDependency));
  writeFileSync(path, JSON.stringify(manifest));
};

const makeProject = ({ name, options }) =>
{
  run(rattlevel, ['new', name, ...options]);
  pointAtPackages(join(projectsFolder, name));
  run(join(root, 'scripts', 'run-program.sh'), [`.new-projects/${name}`, 'test']);
};

const buildProjectCase = (name, programArguments, judge) => ({
  name: `the project ${[name, ...programArguments].join(' ')}`,
  path: join(projectsFolder, name, '.rattlebell', 'build', name),
  programArguments,
  projectFolder: join(projectsFolder, name),
  judge,
});

const buildNewCase = (programArguments, judge) => ({
  name: `new ${programArguments.join(' ')}`,
  path: rattlevel,
  programArguments: ['new', ...programArguments],
  projectFolder: projectsFolder,
  judge,
});

// What stands in the folder of the projects before the program writes one: an empty folder, which it takes, and what a
// call that was killed leaves.
const EMPTY_FOLDER = 'empty';
const LEFT_DRAFT = '.left.new';

rmSync(projectsFolder, { recursive: true, force: true });

for (const name of [EMPTY_FOLDER, LEFT_DRAFT])
{
  mkdirSync(join(projectsFolder, name), { recursive: true });
}

choices.forEach(makeProject);

await checkCases('check-new-projects.mjs', () => [
  ...choices.map(({ name }) => buildProjectCase(name, [], endAfterPage(new RegExp(`<title>${name}</title>`, 'u')))),
  buildProjectCase('sqlite', ['migrate'], endByItself(0, /0001_create_users/u)),
  buildNewCase([EMPTY_FOLDER], endByItself(0, /^Which database\? \[sqlite\] \(nobody is asked\)$/mu)),
  buildNewCase(['sqlite'], endByItself(1, /^error: sqlite is there already and is no empty folder/u)),
  buildNewCase(['left'], endByItself(1, /\.left\.new is there already, from a call that still runs/u)),
  buildNewCase(['Club'], endByItself(2, /^NAME: expected lower-case letters and digits/u)),
  buildNewCase(['beasync'], endByItself(2, /^NAME: this name is taken by Rattle or by the framework/u)),
  buildNewCase(['club', '--database', 'oracle'], endByItself(2, /expected one of sqlite, postgres, mysql/u)),
]);

const dueNames = [LEFT_DRAFT, EMPTY_FOLDER, ...choices.map(({ name }) => name)].sort();
const names = readdirSync(projectsFolder).sort();

if (names.join() !== dueNames.join())
{
  reportFaults([`.new-projects holds ${names.join(', ')}, where only ${dueNames.join(', ')} are due`]);
}
