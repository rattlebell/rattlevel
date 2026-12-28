// Holds what the program `rattlevel make` writes to the framework: it makes one part of each kind in a copy of
// examples/tour, puts the lines that the program prints where they belong, and holds the calls that it refuses. Its
// arguments are the path of bell, and how the built program starts: `directly`, or `by-bell` where this machine does
// not run it. The copy is left in .rattlebell/made of the root, which no commit holds, for the caller to build and to
// run with the argument test, by which tests/made/made_checks.rt runs what was made. Exit 0 is a pass.
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { readFiles, reportFaults, root, runProgram } from './root-check.mjs';

const MANIFEST_FILE = 'rattlebell.json';
const MAIN_FILE = 'src/main.rt';
const CHECKS_FILE = 'src/checks.rt';
// The module that takes a whole function as the program prints it, and what stands there before.
const LISTED_MIGRATIONS_FILE = 'src/listed_migrations.rt';
const LISTED_MIGRATIONS_START = '// The function comes here.';
// The examples lie as deep as the copy, so the paths of the manifest lead to the packages from there too.
const copyFolder = join(root, '.rattlebell', 'made');
const programPath = join(copyFolder, '.rattlebell/build/dependency-programs/rattlebell__rattlevel/rattlevel');

// A part of each kind, with the file, the places of its lines, and texts of the file that are due. They are about a
// `Cabin`, a type that the tour does not have, since a policy finds its type by the name alone and is refused where two
// have it. The form `Cabin` is a second type of its name, so it comes behind the policy of the model. The handler has
// the same name, and the routes of both have to start.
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
  { words: ['job', 'OpenCabin'], file: 'src/open_cabin.rt', places: ['modules', 'jobs'] },
  { words: ['mail', 'CabinMail'], file: 'src/cabin_mail.rt', places: ['modules', 'packages'] },
  { words: ['command', 'CountCabins'], file: 'src/count_cabins.rt', places: ['modules', 'commands'] },
  { words: ['event', 'CabinOpened'], file: 'src/cabin_opened.rt', places: ['modules', 'listeners'] },
  {
    words: ['policy', 'Cabin', '--user', 'Member'],
    file: 'src/cabin_policy.rt',
    places: ['modules'],
    dueTexts: ['use crate::cabins::Cabin;', 'use crate::members::Member;'],
  },
  {
    words: ['policy', 'APIKey', '--user', 'HTTPUser'],
    file: 'src/api_key_policy.rt',
    places: ['modules'],
    dueTexts: [
      'use crate::standing_types::APIKey;',
      'use crate::standing_types::HTTPUser;',
      'pub enum APIKeyAction {',
    ],
  },
  {
    words: ['policy', 'Match', '--user', 'Repeat'],
    file: 'src/match_policy.rt',
    places: ['modules'],
    dueTexts: ['use crate::standing_types::Match;', 'use crate::standing_types::Repeat;'],
  },
  { words: ['form', 'Cabin'], file: 'src/cabin.rt', places: ['modules', 'routes'] },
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

// Types of the application that a policy is for, though no new part may have such a name: two with an acronym in
// capitals, a word of the language, and a name of the prelude.
const STANDING_TYPES_FILE = 'src/standing_types.rt';
const standingTypesModule = `pub struct APIKey;

pub struct HTTPUser;

pub struct Match;

pub struct Repeat;
`;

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

const fencedBlockPattern = /^ *(`{3,}|~{3,})[\s\S]*?^ *\1[`~]*$/gmu;
const headingPattern = /^#{1,6} +(.+)$/gmu;

// The anchors that GitHub gives the headings of a text in Markdown.
export const listAnchors = (markdown) =>
  [...markdown.replaceAll(fencedBlockPattern, '').matchAll(headingPattern)].map(([, heading]) =>
    heading
      .trim()
      .toLowerCase()
      .replaceAll(/[^\p{L}\p{N}_ -]/gu, '')
      .replaceAll(' ', '-'),
  );

// Whether the guide is a heading in the README of a package here, as the registry shows it.
const isGuide = (guide) =>
{
  const pattern = /^https:\/\/rattlebell\.com\/packages\/rattlebell__(\w+)#user-content-(.+)$/u;
  const [, name, anchor] = String(guide).match(pattern) ?? [];
  const readmes = name === undefined ? [] : readFiles(`packages/${name}/README.md`);

  return readmes.some(({ text }) => listAnchors(text).includes(anchor));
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

  if (!isGuide(answer.guide))
  {
    faults.push(`${call}: gives no guide that a README of a package has, but ${JSON.stringify(answer.guide)}`);
  }

  return { lines: faults.length === 0 ? answer.lines : [], faults };
};

// The faults of the text of a made file: a placeholder that is left, and a due text that is missing.
export const findTextFaults = ({ file, dueTexts = [] }, text) => [
  ...[...text.matchAll(/\$\w+/gu)].map(([placeholder]) => `${file}: still holds the placeholder ${placeholder}`),
  ...dueTexts.filter((dueText) => !text.includes(dueText)).map((dueText) => `${file}: does not hold "${dueText}"`),
];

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
    buildLineEdit('modules', 'mod standing_types;'),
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

// The faults of the same call with `--json`: the program has the kinds of which a part is made here, and no other.
export const findKindFaults = (run) =>
{
  const answer = run.status === 0 ? parseJson(run.stdout) : undefined;
  const isListed = ({ kind, about }) => typeof kind === 'string' && typeof about === 'string';

  if (!Array.isArray(answer) || !answer.every(isListed))
  {
    return [`make --json: gives no JSON with the kinds, but ${describeRun(run)}`];
  }

  const listedKinds = answer.map(({ kind }) => kind);

  return [
    ...kinds.filter((kind) => !listedKinds.includes(kind)).map((kind) => `make --json: does not list the kind ${kind}`),
    ...listedKinds
      .filter((kind) => !kinds.includes(kind))
      .map((kind) => `make --json: lists the kind ${kind}, of which scripts/check-make.mjs makes no part`),
  ];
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
  { words: ['model', 'A'], status: 2, saidTexts: [USAGE, '`as`'] },
  { words: ['model', 'Require'], status: 2, saidTexts: [USAGE, '`requires`'] },
  { words: ['job', 'Match'], status: 2, saidTexts: [USAGE, 'a word of the language'] },
  { words: ['job', 'Repeat'], status: 2, saidTexts: [USAGE, 'std brings'] },
  { words: ['command', 'Serve'], status: 2, saidTexts: [USAGE, '`serve`'] },
  { words: ['command', 'Help'], status: 2, saidTexts: [USAGE, '`help`'] },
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

const readSources = () => readFiles('.rattlebell/made/src/**/*.rt');

// Makes the copy anew, with a lock that the first install brings up to its manifest.
const makeCopy = () =>
{
  rmSync(copyFolder, { recursive: true, force: true });
  mkdirSync(copyFolder, { recursive: true });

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
  writeFileSync(join(copyFolder, STANDING_TYPES_FILE), standingTypesModule);
};

// The faults of an install in the copy. Where the environment sets CI, bell changes no lock without the flag.
const installCopy = (runBell) =>
{
  const install = runBell('install', '--no-frozen-lockfile');

  return install.status === 0 ? [] : [`${copyFolder}: the install fails: ${describeRun(install)}`];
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
      faults: faults.length > 0 ? faults : findTextFaults(part, readCopyFile(part.file)),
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

const checkMake = (bell, isStartedDirectly) =>
{
  // The script of the copy calls bell by its name.
  process.env.PATH = `${dirname(bell)}${delimiter}${process.env.PATH}`;

  const runBell = (...bellArguments) => runProgram(bell, copyFolder, bellArguments);

  makeCopy();

  const copyFaults = installCopy(runBell);

  if (copyFaults.length > 0)
  {
    return copyFaults;
  }

  const makeDirectly = (words, folder) => runProgram(programPath, folder, ['make', ...words]);
  // Where bell starts the program, it does so in a container, which takes longer for each call.
  const runMake = (words) =>
    isStartedDirectly ? makeDirectly(words, copyFolder) : runBell('run', 'rattlevel', 'make', ...words);
  const { madeParts, faults: makeFaults } = makeParts(runBell, runMake);

  // What follows rests on the made parts, so it would only repeat their faults.
  if (makeFaults.length > 0)
  {
    return makeFaults;
  }

  // Bell starts a program in the folder of a project alone, so only a direct call gets into a folder that is none.
  const outsideCall = { words: ['model', 'Tent'], status: 1, saidTexts: [MAIN_FILE] };
  const outsideFaults = isStartedDirectly
    ? findRefusalFaults(outsideCall, makeDirectly(outsideCall.words, join(copyFolder, 'src')))
    : [];
  const callFaults = [
    ...findListFaults(runMake([])),
    ...findKindFaults(runMake(['--json'])),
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

  // The lines of the made parts add a package.
  return [...callFaults, ...placeFaults, ...installCopy(runBell)];
};

if (import.meta.main)
{
  const [bellArgument, startArgument] = process.argv.slice(2);

  if (bellArgument === undefined || !['directly', 'by-bell'].includes(startArgument))
  {
    throw new Error('usage: node scripts/check-make.mjs <bell> directly|by-bell');
  }

  // Every call runs in another folder, where a relative path of the caller would lead elsewhere.
  const faults = checkMake(resolve(bellArgument), startArgument === 'directly');

  reportFaults(faults);

  if (faults.length === 0)
  {
    console.log(`check-make.mjs: ${parts.length} parts are made in ${copyFolder}`);
  }
}
