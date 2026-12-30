// Makes projects with `rattlevel new`, for check-new-projects.mjs and make-database-projects.mjs. They stand in
// .new-projects of the root, which no commit holds, and take the packages beside it, since a published one has no
// change of this checkout.
import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual, promisify } from 'node:util';

import { addFrontendFiles } from './new-frontends.mjs';
import { reportFaults, root } from './root-check.mjs';

export const projectsFolder = join(root, '.new-projects');

// Each choice has a project that has its name. Its settings name these variables behind a `#`, for a program in Docker
// and a database beside it on the machine.
export const databases = [
  { name: 'sqlite', options: ['--database', 'sqlite'], dockerVariables: [] },
  { name: 'postgres', options: ['--database', 'postgres'], dockerVariables: ['DATABASE_URL', 'DATABASE_TLS'] },
  {
    name: 'mysql',
    options: ['--database', 'mysql'],
    dockerVariables: ['DATABASE_URL', 'DATABASE_TLS', 'DATABASE_SERVER_KEY'],
  },
];

// Only the address of a server differs in Docker.
export const serverDatabases = databases.filter(({ dockerVariables }) => dockerVariables.length > 0);

// Those of the databases have the frontend that nobody has to choose, the templates with plain styles.
export const frontends = [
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

const readManifest = (projectFolder) => JSON.parse(readFileSync(join(projectFolder, 'rattlebell.json'), 'utf8'));

// What the manifest of every project says, beside what bell itself holds it to.
const dueManifest = {
  rattle: readManifest(join(root, 'tests')).rattle,
  minimumReleaseAgeExclude: ['rattlebell__*'],
  scripts: { make: 'bell run rattlevel make' },
};

const execute = promisify(execFile);

// The projects are made side by side, so each run keeps its output for itself, and shows it where it fails.
export const run = async (path, programArguments, folder) =>
{
  try
  {
    await execute(path, programArguments, { cwd: folder, maxBuffer: Number.POSITIVE_INFINITY });
  }
  catch (error)
  {
    const command = [path, ...programArguments].join(' ');
    // A program that is not there, or that a signal ended, wrote nothing that says so.
    const reason = error.signal ?? error.code;

    throw new Error(`${command} failed in ${folder} with ${reason}:\n${error.stdout}${error.stderr}`, { cause: error });
  }
};

const expectProjectAsDue = ({ name, dockerVariables }) =>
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
  const faults = parts
    .filter(({ value, due }) => !isDeepStrictEqual(value, due))
    .map(({ part, value, due }) =>
      `the project ${name}: ${part} is ${JSON.stringify(value)}, and due is ${JSON.stringify(due)}`);

  if (faults.length > 0)
  {
    throw new Error(faults.join('\n'));
  }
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

const makeProject = async ({ bellPath, rattlevel }, choice) =>
{
  const projectFolder = join(projectsFolder, choice.name);

  await run(rattlevel, ['new', choice.name, ...choice.options], projectsFolder);
  expectProjectAsDue(choice);
  pointAtPackages(projectFolder);
  // A new project has no lock yet, and in CI bell writes one only when it is told to.
  await run(bellPath, ['install', '--no-frozen-lockfile'], projectFolder);

  if (choice.frontend !== undefined)
  {
    addFrontendFiles(choice, projectFolder);
    await run('pnpm', ['install', '--frozen-lockfile'], join(projectFolder, 'frontend'));
    await run('pnpm', ['build'], join(projectFolder, 'frontend'));
  }

  await run(join(root, 'scripts', 'run-program.sh'), [`.new-projects/${choice.name}`, 'test'], root);
};

// The message of each task that failed, once all have ended: a build that goes on would hold its project against the
// next run.
export const gatherFaults = async (tasks) =>
{
  const outcomes = await Promise.allSettled(tasks);

  return outcomes.filter(({ status }) => status === 'rejected').map(({ reason }) => reason.message);
};

export const clearProjects = () =>
{
  rmSync(projectsFolder, { recursive: true, force: true });
  mkdirSync(projectsFolder);
};

// Writes a project of each choice by the paths of the two programs, builds it, and runs its test. Where one fails, the
// process ends here, since nothing can be asked of a program that is not built.
export const makeProjects = async (programs, choices) =>
{
  const faults = await gatherFaults(choices.map((choice) => makeProject(programs, choice)));

  reportFaults(faults);

  if (faults.length > 0)
  {
    process.exit();
  }
};
