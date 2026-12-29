// Holds what `rattlevel new` writes, with the paths of bell and of the program rattlevel as its arguments. It makes a
// project of each choice, as new-projects.mjs says, asks its first page, and works on the frontend of each with
// Tailwind. Exit 0 is a pass.
import { mkdirSync, readdirSync, readFileSync, statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';

import { buildDevCase, findManifestFaults, visitFrontend } from './new-frontends.mjs';
import { clearProjects, databases, frontends, makeProjects, projectsFolder } from './new-projects.mjs';
import { checkCases, endAfterPage, endByItself } from './programs.mjs';
import { readPathArguments, reportFaults } from './root-check.mjs';

const [bellPath, rattlevel] = readPathArguments('bell', 'rattlevel');
const choices = [...databases, ...frontends];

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

clearProjects();
mkdirSync(join(projectsFolder, EMPTY_FOLDER), { mode: EMPTY_FOLDER_MODE });
mkdirSync(join(projectsFolder, LEFT_DRAFT));

for (const [name, target] of Object.entries(links))
{
  symlinkSync(target, join(projectsFolder, name));
}

await makeProjects({ bellPath, rattlevel }, choices);

const readFrontendManifest = ({ name }) =>
  JSON.parse(readFileSync(join(projectsFolder, name, 'frontend', 'package.json'), 'utf8'));

reportFaults(
  findManifestFaults(frontends.map((choice) => ({ ...choice, manifest: readFrontendManifest(choice) }))),
);

const words = databases.map(({ name }) => name);
const unknownWordPattern = new RegExp(`expected one of ${words.join(', ')}$`, 'mu');

await checkCases('check-new-projects.mjs', () => [
  ...words.map((name) => buildProjectCase(name, [], endAfterPage(new RegExp(`>${name}</title>`, 'u')))),
  ...frontends.map((choice) =>
    buildProjectCase(choice.name, [], visitFrontend(choice, join(projectsFolder, choice.name)))),
  buildProjectCase('sqlite', ['migrate'], endByItself(0, /0001_create_users/u)),
  buildNewCase([EMPTY_FOLDER], endInEmptyFolder),
  ...['sqlite', ...Object.keys(links)].map((name) => buildNewCase([name], endAtTaken(name))),
  buildNewCase(['left'], endByItself(1, /\.left\.new is there already, from a call that still runs/u)),
  buildNewCase(['Club'], endByItself(2, /^NAME: expected lower-case letters and digits/u)),
  buildNewCase(['beasync'], endByItself(2, /^NAME: this name is taken by Rattle or by the framework/u)),
  buildNewCase(['club', '--database', 'oracle'], endByItself(2, unknownWordPattern)),
]);

// Behind the cases above, since `pnpm dev` writes the stylesheet that one of them asks for.
await checkCases('check-new-projects.mjs', () =>
  frontends
    .filter(({ styles }) => styles === 'tailwind')
    .map((choice) => buildDevCase(choice, join(projectsFolder, choice.name))));

const dueNames = [LEFT_DRAFT, EMPTY_FOLDER, ...Object.keys(links), ...choices.map(({ name }) => name)].sort();
const names = readdirSync(projectsFolder).sort();

if (names.join() !== dueNames.join())
{
  reportFaults([`.new-projects holds ${names.join(', ')}, where only ${dueNames.join(', ')} are due`]);
}
