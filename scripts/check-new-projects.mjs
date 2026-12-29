// Holds what `rattlevel new` writes, with the paths of bell and of the program rattlevel as its arguments. It writes a
// project of each choice into .new-projects of the root, which no commit holds, points it at the packages beside it,
// since a published one has no change of this checkout, builds it, runs its test, and asks its first page. Exit 0 is a
// pass.
import { execFile } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual, promisify } from 'node:util';

import { addClasses, findManifestFaults, visitFrontend } from './new-frontends.mjs';
import { checkCases, endAfterPage, endByItself } from './programs.mjs';
import { readPathArguments, reportFaults, root } from './root-check.mjs';

const [bellPath, rattlevel] = readPathArguments('bell', 'rattlevel');
const projectsFolder = join(root, '.new-projects');
// Each choice has a project that has its name. Its settings name these variables behind a `#`, for a program in Docker
// and a database beside it on the machine.
const databases = [
  { name: 'sqlite', options: ['--database', 'sqlite'], dockerVariables: [] },
  { name: 'postgres', options: ['--database', 'postgres'], dockerVariables: ['DATABASE_URL', 'DATABASE_TLS'] },
  {
    name: 'mysql',
    options: ['--database', 'mysql'],
    dockerVariables: ['DATABASE_URL', 'DATABASE_TLS', 'DATABASE_SERVER_KEY'],
  },
];
// Those of the databases have the frontend that nobody has to choose, the templates with plain styles.
const frontends = [
  { name: 'templates_tailwind', frontend: 'templates', styles: 'tailwind' },
  { name: 'react', frontend: 'react', styles: 'plain' },
  { name: 'react_tailwind', frontend: 'react', styles: 'tailwind' },
  { name: 'vue', frontend: 'vue', styles: 'plain' },
  { name: 'vue_tailwind', frontend: 'vue', styles: 'tailwind' },
].map((choice) => ({
  ...choice,
  options: ['--frontend', choice.frontend, '--styles', choice.styles],
  dockerVariables: [],
}));
const choices = [...databases, ...frontends];

const readJson = (...path) => JSON.parse(readFileSync(join(...path), 'utf8'));

const readManifest = (projectFolder) => readJson(projectFolder, 'rattlebell.json');

// What the manifest of every project says, beside what bell itself holds it to.
const dueManifest = {
  rattle: readManifest(join(root, 'tests')).rattle,
  minimumReleaseAgeExclude: ['rattlebell__*'],
  scripts: { make: 'bell run rattlevel make' },
};

const execute = promisify(execFile);

// The projects are made side by side, so each run keeps its output for itself, and shows it where it fails.
const run = async (path, programArguments, folder = projectsFolder) =>
{
  try
  {
    await execute(path, programArguments, { cwd: folder, maxBuffer: Number.POSITIVE_INFINITY });
  }
  catch (error)
  {
    throw new Error(`${[path, ...programArguments].join(' ')} failed in ${folder}:\n${error.stdout}${error.stderr}`);
  }
};

const findProjectFaults = ({ name, dockerVariables }) =>
{
  const manifest = readManifest(join(projectsFolder, name));
  const settings = readFileSync(join(projectsFolder, name, '.env.example'), 'utf8');
  const parts = [
    ...Object.entries(dueManifest).map(([key, due]) =>
      ({ part: `${key} of rattlebell.json`, value: manifest[key], due })),
    {
      part: 'what .env.example holds ready for Docker',
      value: [...settings.matchAll(/^# (DATABASE_\w+)=/gmu)].map(([, variable]) => variable),
      due: dockerVariables,
    },
  ];

  return parts
    .filter(({ value, due }) => !isDeepStrictEqual(value, due))
    .map(({ part, value, due }) =>
      `the project ${name}: ${part} is ${JSON.stringify(value)}, and due is ${JSON.stringify(due)}`);
};

// The ranges stay beside the paths, so bell holds the packages here to them.
const pointAtPackages = (projectFolder) =>
{
  const manifest = readManifest(projectFolder);
  const toDependency = ([name, range]) => [
    name,
    { path: `../../packages/${name.replace('rattlebell__', '')}`, version: range },
  ];

  manifest.dependencies = Object.fromEntries(Object.entries(manifest.dependencies).map(toDependency));
  writeFileSync(join(projectFolder, 'rattlebell.json'), JSON.stringify(manifest));
};

const makeProject = async (choice) =>
{
  const projectFolder = join(projectsFolder, choice.name);

  await run(rattlevel, ['new', choice.name, ...choice.options]);
  reportFaults(findProjectFaults(choice));
  pointAtPackages(projectFolder);
  // A new project has no lock yet, and in CI bell writes one only when it is told to.
  await run(bellPath, ['install', '--no-frozen-lockfile'], projectFolder);

  if (choice.frontend !== undefined)
  {
    addClasses(projectFolder);
    await run('pnpm', ['install', '--frozen-lockfile'], join(projectFolder, 'frontend'));
    await run('pnpm', ['build'], join(projectFolder, 'frontend'));
  }

  await run(join(root, 'scripts', 'run-program.sh'), [`.new-projects/${choice.name}`, 'test']);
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

// What stands in the folder of the projects before the program writes one: an empty folder, which it takes, what a call
// that was killed leaves, and two links, one to an empty folder and one to nothing.
const EMPTY_FOLDER = 'empty';
const EMPTY_FOLDER_MODE = 0o700;
const LEFT_DRAFT = '.left.new';
const links = { linked: LEFT_DRAFT, dangling: 'nothing' };

// The project has the permissions of the folder it takes, so it shows nobody more than its owner did.
const endInEmptyFolder = async (program) =>
{
  await endByItself(0, /^Which database\? \[sqlite\] \(nobody is asked\)$/mu)(program);

  const mode = statSync(join(projectsFolder, EMPTY_FOLDER)).mode & 0o777;

  if (mode !== EMPTY_FOLDER_MODE)
  {
    throw new Error(`its folder has the mode ${mode.toString(8)}, not ${EMPTY_FOLDER_MODE.toString(8)}`);
  }
};

// The whole output, so nothing was asked before.
const endAtTaken = (name) =>
  endByItself(1, new RegExp(`^error: ${name} is there already and is no empty folder, so nothing was written\n$`, 'u'));

rmSync(projectsFolder, { recursive: true, force: true });
mkdirSync(projectsFolder);
mkdirSync(join(projectsFolder, EMPTY_FOLDER), { mode: EMPTY_FOLDER_MODE });
mkdirSync(join(projectsFolder, LEFT_DRAFT));

for (const [name, target] of Object.entries(links))
{
  symlinkSync(target, join(projectsFolder, name));
}

await Promise.all(choices.map(makeProject));
reportFaults(
  findManifestFaults(
    frontends.map((choice) => ({
      ...choice,
      manifest: readJson(projectsFolder, choice.name, 'frontend', 'package.json'),
    })),
  ),
);

const words = databases.map(({ name }) => name);
const unknownWordPattern = new RegExp(`expected one of ${words.join(', ')}$`, 'mu');

await checkCases('check-new-projects.mjs', () => [
  ...words.map((name) => buildProjectCase(name, [], endAfterPage(new RegExp(`>${name}</title>`, 'u')))),
  ...frontends.map((choice) => buildProjectCase(choice.name, [], visitFrontend(choice))),
  buildProjectCase('sqlite', ['migrate'], endByItself(0, /0001_create_users/u)),
  buildNewCase([EMPTY_FOLDER], endInEmptyFolder),
  ...['sqlite', ...Object.keys(links)].map((name) => buildNewCase([name], endAtTaken(name))),
  buildNewCase(['left'], endByItself(1, /\.left\.new is there already, from a call that still runs/u)),
  buildNewCase(['Club'], endByItself(2, /^NAME: expected lower-case letters and digits/u)),
  buildNewCase(['beasync'], endByItself(2, /^NAME: this name is taken by Rattle or by the framework/u)),
  buildNewCase(['club', '--database', 'oracle'], endByItself(2, unknownWordPattern)),
]);

const dueNames = [LEFT_DRAFT, EMPTY_FOLDER, ...Object.keys(links), ...choices.map(({ name }) => name)].sort();
const names = readdirSync(projectsFolder).sort();

if (names.join() !== dueNames.join())
{
  reportFaults([`.new-projects holds ${names.join(', ')}, where only ${dueNames.join(', ')} are due`]);
}
