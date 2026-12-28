// Holds what the program `rattlevel make` writes to the framework, with the path of bell as its argument: it makes one
// part of each kind in a copy of examples/tour, puts the lines that the program prints where they belong, and holds the
// calls that it refuses. The copy is left in .rattlebell/made of the root, which no commit holds, for the caller to
// build and to run with the argument test, by which tests/made/made_checks.rt runs what was made. Exit 0 is a pass.
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, globSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { installBellProject } from './bell-project.mjs';
import { reportFaults, root } from './root-check.mjs';

const MANIFEST_FILE = 'rattlebell.json';
const MAIN_FILE = 'src/main.rt';
const CHECKS_FILE = 'src/checks.rt';
// The module that takes a whole function as the program prints it, and what stands there before.
const LISTED_MIGRATIONS_FILE = 'src/listed_migrations.rt';
const LISTED_MIGRATIONS_START = '// The function comes here.';
// The examples lie as deep as the copy, so the paths of the manifest lead to the packages from there too.
const copyFolder = join(root, '.rattlebell', 'made');

// A part of each kind, with the file and the places of its lines that are due. The tour has a `Hut` of its own, in
// macros.rt, beside which the policy of a second one would have two types to choose from.
export const parts = [
  { words: ['model', 'Cabin', '--migration'], file: 'src/cabins.rt', places: ['modules', 'migrations'] },
  {
    words: ['migration', 'add_beds_to_cabins'],
    file: 'src/add_beds_to_cabins.rt',
    places: ['modules', 'migrations'],
  },
  {
    words: ['migration', 'clean_cabins'],
    file: 'src/clean_cabins.rt',
    places: ['modules', 'migrations'],
    isPlacedByList: true,
  },
  { words: ['handler', 'Cabin'], file: 'src/cabin_handlers.rt', places: ['modules', 'routes'] },
  { words: ['form', 'NewCabin'], file: 'src/new_cabin.rt', places: ['modules', 'routes'] },
  { words: ['job', 'OpenCabin'], file: 'src/open_cabin.rt', places: ['modules', 'jobs'] },
  { words: ['mail', 'CabinMail'], file: 'src/cabin_mail.rt', places: ['modules', 'packages'] },
  { words: ['command', 'CountCabins'], file: 'src/count_cabins.rt', places: ['modules', 'commands'] },
  { words: ['event', 'CabinOpened'], file: 'src/cabin_opened.rt', places: ['modules', 'listeners'] },
  { words: ['policy', 'Cabin', '--user', 'Member'], file: 'src/cabin_policy.rt', places: ['modules'] },
  { words: ['test', 'Cabin'], file: 'src/cabin_checks.rt', places: ['modules', 'checks'] },
  { words: ['middleware', 'CheckKey'], file: 'src/check_key.rt', places: ['modules', 'middleware'] },
  {
    words: ['seeder', 'Cabin'],
    file: 'src/cabin_seeder.rt',
    places: ['modules', 'seeders'],
    isPlacedByList: true,
  },
];

export const kinds = [...new Set(parts.map(({ words }) => words[0]))];

// The text of the tour that the lines of a place go before, so that several of them keep their order.
const anchors = {
  modules: { file: MAIN_FILE, text: 'mod first_route;' },
  routes: { file: MAIN_FILE, text: '.routes(define_club)' },
  middleware: { file: MAIN_FILE, text: 'routes.middleware(Sessions::in_records())' },
  migrations: { file: MAIN_FILE, text: '    migrations\n}' },
  seeders: { file: MAIN_FILE, text: 'fn lone_commands()' },
  jobs: { file: 'src/news.rt', text: '.on(tell_member)' },
  listeners: { file: MAIN_FILE, text: '.on_stop(Databases::close)' },
  commands: { file: MAIN_FILE, text: '.commands(lone_commands())' },
  checks: { file: CHECKS_FILE, text: 'println!("tour: every check passed");' },
};

// The places whose line stands in a function of the application, which the program gives whole beside the line.
const listPlaces = ['migrations', 'seeders'];

const describeCall = (words) => ['make', ...words].join(' ');

const describeRun = ({ status, stdout, stderr }) => `exit ${status}\n${stdout}${stderr}`;

const parseJson = (text) =>
{
  try
  {
    return JSON.parse(text);
  }
  catch
  {
    return undefined;
  }
};

// What the program said of a part it made, as `{ lines, faults }`. There are no lines where there is a fault.
export const readAnswer = ({ words, file, places }, run) =>
{
  const call = describeCall(words);
  const answer = run.status === 0 ? parseJson(run.stdout) : undefined;

  if (!Array.isArray(answer?.lines))
  {
    return { lines: [], faults: [`${call}: gives no JSON with lines, but ${describeRun(run)}`] };
  }

  const faults = [];
  const saidPlaces = answer.lines.map(({ place }) => place);

  if (answer.file !== file)
  {
    faults.push(`${call}: names the file ${answer.file}, and due is ${file}`);
  }

  if (!isDeepStrictEqual(saidPlaces.toSorted(), places.toSorted()))
  {
    faults.push(`${call}: gives lines for ${saidPlaces.join(', ')}, and due are ${places.join(', ')}`);
  }

  for (const { place, line, list } of answer.lines)
  {
    if (typeof line !== 'string' || (listPlaces.includes(place) ? typeof list !== 'string' : list !== null))
    {
      faults.push(`${call}: gives for ${place} the line ${JSON.stringify(line)} and the list ${JSON.stringify(list)}`);
    }
  }

  if (typeof answer.guide !== 'string' || !answer.guide.startsWith('https://'))
  {
    faults.push(`${call}: gives no guide to read on, but ${JSON.stringify(answer.guide)}`);
  }

  return { lines: faults.length === 0 ? answer.lines : [], faults };
};

export const findPlaceholderFaults = (file, text) =>
  [...text.matchAll(/\$\w+/gu)].map(([placeholder]) => `${file}: still holds the placeholder ${placeholder}`);

const buildLineEdit = (place, line) =>
{
  const { file, text } = anchors[place];

  return { place, file, text, replacement: `${line}\n${text}` };
};

const buildDependencyEdit = (line) =>
{
  const name = line.match(/^bell add @rattlebell\/(\w+)$/u)?.[1];
  const text = '"dependencies": {';

  return {
    place: 'packages',
    file: MANIFEST_FILE,
    text,
    // A line of another form gives a name that no package has, which the install then says.
    replacement: `${text}\n"rattlebell__${name ?? line}": { "path": "../../packages/${name ?? line}" },`,
  };
};

// Both forms the program prints have to compile: the line, for an application that has the function of the place, and
// the whole function, for one that has none. The tour has a function of its migrations and none of its seeders, so the
// function of the seeders goes in as it stands, and that of one migration into a module of its own, whose migrations
// the function of the tour takes in.
const buildListEdits = (place, list) =>
{
  if (place === 'seeders')
  {
    const text = 'migrations::commands(migrations, Vec::new)';

    return [
      buildLineEdit(place, list),
      { place, file: MAIN_FILE, text, replacement: 'migrations::commands(migrations, seeders)' },
    ];
  }

  return [
    { place, file: LISTED_MIGRATIONS_FILE, text: LISTED_MIGRATIONS_START, replacement: `pub ${list}\n` },
    buildLineEdit('modules', 'mod listed_migrations;'),
    buildLineEdit(place, 'migrations.extend(crate::listed_migrations::migrations());'),
  ];
};

// The edits of the copy that a line asks for, each as the text of a file and what stands in its place.
const buildEdits = ({ place, line, list }, isPlacedByList) =>
{
  if (place === 'packages')
  {
    return [buildDependencyEdit(line)];
  }

  return isPlacedByList && listPlaces.includes(place) ? buildListEdits(place, list) : [buildLineEdit(place, line)];
};

// Puts the lines of the made parts into the texts of the copy, by their files. Gives the new texts, and a fault for
// each text of the tour that is not there exactly once.
export const placeLines = (texts, madeParts) =>
{
  const placedTexts = new Map([...texts, [LISTED_MIGRATIONS_FILE, LISTED_MIGRATIONS_START]]);
  const faults = [];
  const edits = [
    buildLineEdit('modules', 'mod made_checks;'),
    buildLineEdit('checks', 'crate::made_checks::check(&handle).await?;'),
    ...madeParts.flatMap(({ lines, isPlacedByList }) => lines.flatMap((line) => buildEdits(line, isPlacedByList))),
  ];

  for (const { place, file, text, replacement } of edits)
  {
    const pieces = placedTexts.get(file).split(text);

    if (pieces.length === 2)
    {
      placedTexts.set(file, pieces.join(replacement));
    }
    else
    {
      faults.push(`${place}: ${file} holds ${JSON.stringify(text)} ${pieces.length - 1} times, and due is once`);
    }
  }

  return { texts: placedTexts, faults };
};

// The faults of a call that is refused: its exit status, nothing on the standard output, and each text on the standard
// error.
export const findRefusalFaults = ({ words, status, saidTexts }, run) =>
{
  const call = describeCall(words);
  const isRefused = run.status === status && run.stdout === '';
  const missingTexts = saidTexts.filter((text) => !run.stderr.includes(text));

  return [
    ...(isRefused ? [] : [`${call}: is not refused with exit ${status} and no output, but ${describeRun(run)}`]),
    ...missingTexts.map((text) => `${call}: does not say "${text}", but ${describeRun(run)}`),
  ];
};

// The faults of the call without a kind, which lists each kind at the start of a line of its own.
export const findListFaults = (run) =>
{
  const firstWords = run.stdout.split('\n').map((line) => line.trim().split(/\s+/u)[0]);
  const missingKinds = kinds.filter((kind) => firstWords.filter((word) => word === kind).length !== 1);

  if (run.status === 0 && missingKinds.length === 0)
  {
    return [];
  }

  return [`make: does not list each kind in a line of its own (${missingKinds.join(', ')}), but ${describeRun(run)}`];
};

// The faults of a migration made beside one with a later date: its name has to sort behind that one.
export const findOrderFaults = (file, text, laterName) =>
{
  const name = text.match(/Migration::new\(\s*"([^"]+)"/u)?.[1];

  return name !== undefined && name > laterName ? [] : [`${file}: names its migration ${name}, before ${laterName}`];
};

const USAGE = 'Usage: make';

const refusals = [
  { words: ['cabin', 'Cabin'], status: 2, saidTexts: [USAGE, ...kinds] },
  ...['HTTPServer', '2Cabin', 'Cabín', 'a__b'].map((name) => ({
    words: ['model', name],
    status: 2,
    saidTexts: [USAGE],
  })),
  { words: ['job', 'CloseCabin', '--migration'], status: 2, saidTexts: [USAGE, '--migration'] },
  { words: ['model', 'Tent', '--user', 'Member'], status: 2, saidTexts: [USAGE, '--user'] },
  { words: ['policy', 'Cabin'], status: 2, saidTexts: [USAGE, '--user'] },
  { words: ['policy', 'Tent', '--user', 'Member'], status: 1, saidTexts: ['Tent'] },
  { words: ['model', 'Cabin'], status: 1, saidTexts: ['src/cabins.rt'] },
];

const LATER_MIGRATION = '2999_12_31_close_cabins';
const laterModule = `use rattlebell__rattlevel::database::migrations::{Migration, Steps};

fn close_cabins(_steps: &mut Steps) {}

fn open_cabins(_steps: &mut Steps) {}

pub fn migrations() -> Vec<Migration> {
    vec![Migration::new("${LATER_MIGRATION}", close_cabins, open_cabins)]
}
`;

const readCopyFile = (file) => readFileSync(join(copyFolder, file), 'utf8');

const readSources = () =>
  new Map(globSync('src/**/*.rt', { cwd: copyFolder }).sort().map((file) => [file, readCopyFile(file)]));

const fillCopy = () =>
{
  const tourFolder = join(root, 'examples', 'tour');
  const manifest = JSON.parse(readFileSync(join(tourFolder, MANIFEST_FILE), 'utf8'));
  // The script that `rattlevel new` writes into the manifest of an application.
  const copyManifest = { ...manifest, scripts: { make: 'bell run rattlevel make' } };

  cpSync(join(tourFolder, 'src'), join(copyFolder, 'src'), { recursive: true });
  writeFileSync(join(copyFolder, MANIFEST_FILE), `${JSON.stringify(copyManifest, undefined, 2)}\n`);
  // This lock holds every package of the registry that the copy needs, that of the mail too, and the one of the tour
  // does not.
  copyFileSync(join(root, 'tests', 'rattlebell.lock'), join(copyFolder, 'rattlebell.lock'));
  copyFileSync(join(root, 'tests', 'made', 'made_checks.rt'), join(copyFolder, 'src', 'made_checks.rt'));
};

const startProgram = (words, folder) =>
{
  const program = join(copyFolder, '.rattlebell/build/dependency-programs/rattlebell__rattlevel/rattlevel');
  const run = spawnSync(program, ['make', ...words], { cwd: folder, encoding: 'utf8' });

  if (run.error)
  {
    throw run.error;
  }

  return run;
};

// Makes each part, and gives the parts with their lines, and the faults.
const makeParts = (runBell, runMake) =>
{
  const madeParts = parts.map((part, index) =>
  {
    // The first call goes the way of a user, and builds the program that the calls after it start.
    const run = index === 0 ? runBell('run', 'make', ...part.words, '--json') : runMake([...part.words, '--json']);
    const { lines, faults } = readAnswer(part, run);

    return {
      ...part,
      lines,
      faults: faults.length > 0 ? faults : findPlaceholderFaults(part.file, readCopyFile(part.file)),
    };
  });

  return { madeParts, faults: madeParts.flatMap(({ faults }) => faults) };
};

// The faults of each refused call, which has to leave every source as it was.
const checkRefusals = (runMake) =>
  refusals.flatMap((refusal) =>
  {
    const sources = readSources();
    const faults = findRefusalFaults(refusal, runMake(refusal.words));

    return isDeepStrictEqual(readSources(), sources)
      ? faults
      : [...faults, `${describeCall(refusal.words)}: is refused, but changes a file below src/`];
  });

const checkOrder = (runMake) =>
{
  const part = { words: ['migration', 'paint_cabins'], file: 'src/paint_cabins.rt', places: ['modules', 'migrations'] };
  const laterPath = join(copyFolder, 'src', 'close_cabins.rt');

  writeFileSync(laterPath, laterModule);

  const { faults } = readAnswer(part, runMake([...part.words, '--json']));
  const orderFaults = faults.length > 0 ? faults : findOrderFaults(part.file, readCopyFile(part.file), LATER_MIGRATION);

  rmSync(laterPath);
  rmSync(join(copyFolder, part.file), { force: true });

  return orderFaults;
};

const checkMake = (bell) =>
{
  // The script of the copy calls bell by its name.
  process.env.PATH = `${dirname(resolve(bell))}${delimiter}${process.env.PATH}`;

  const runBell = installBellProject({ bell, folder: copyFolder, fillFolder: fillCopy, installArguments: [] });
  // The program is one for x86-64 Linux. Elsewhere bell starts it in a container, which takes longer for each call.
  const runsPrograms = process.platform === 'linux' && process.arch === 'x64';
  const runMake = (words) =>
    runsPrograms ? startProgram(words, copyFolder) : runBell('run', 'rattlevel', 'make', ...words);
  const { madeParts, faults: makeFaults } = makeParts(runBell, runMake);

  // What follows rests on the made parts, so it would only repeat their faults.
  if (makeFaults.length > 0)
  {
    return makeFaults;
  }

  // Bell starts a program in the folder of a project alone, so only a direct call gets into a folder that is none.
  const outsideCall = { words: ['model', 'Tent'], status: 1, saidTexts: [MAIN_FILE] };
  const outsideFaults = runsPrograms
    ? findRefusalFaults(outsideCall, startProgram(outsideCall.words, join(copyFolder, 'src')))
    : [];
  const callFaults = [
    ...findListFaults(runMake([])),
    ...checkRefusals(runMake),
    ...outsideFaults,
    ...checkOrder(runMake),
  ];

  const editedFiles = [MANIFEST_FILE, ...Object.values(anchors).map(({ file }) => file)];
  const texts = new Map(editedFiles.map((file) => [file, readCopyFile(file)]));
  const { texts: placedTexts, faults: placeFaults } = placeLines(texts, madeParts);

  for (const [file, text] of placedTexts)
  {
    writeFileSync(join(copyFolder, file), text);
  }

  const install = runBell('install');
  const installFaults = install.status === 0 ? [] : [`the install with the added package: ${describeRun(install)}`];

  return [...callFaults, ...placeFaults, ...installFaults];
};

if (import.meta.main)
{
  const [bellArgument] = process.argv.slice(2);

  if (bellArgument === undefined)
  {
    throw new Error('usage: node scripts/check-make.mjs <bell>');
  }

  const faults = checkMake(bellArgument);

  reportFaults(faults);

  if (faults.length === 0)
  {
    console.log(`check-make.mjs: ${parts.length} parts are made in ${copyFolder}`);
  }
}
