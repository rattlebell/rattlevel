// Holds what the program `rattlevel make` writes to the framework: it makes one part of each kind in a copy of
// examples/tour, puts the lines that the program prints where they belong, and holds the calls that it refuses. Its
// argument is the path of bell. With `--by-bell` it has bell start the built program, for a machine that does not run
// it. The copy is left in .rattlebell/made of the root, which no commit holds, for the caller to build and to run with
// the argument test, by which tests/made/made_checks.rt runs what was made. Exit 0 is a pass.
import { copyFileSync, cpSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { readArguments, readFiles, reportFaults, root, runProgram } from './root-check.mjs';

const byBellOption = '--by-bell';

const MANIFEST_FILE = 'rattlebell.json';
const MAIN_FILE = 'src/main.rt';
const ROUTES_FILE = 'src/routes.rt';
const MIGRATIONS_FILE = 'src/migrations.rt';
const MIGRATIONS_FOLDER = 'src/migrations';
const SEEDERS_FILE = 'src/seeders.rt';
// The examples lie as deep as the copy, so the paths of the manifest lead to the packages from there too.
const copyFolder = join(root, '.rattlebell', 'made');
const programPath = join(copyFolder, '.rattlebell/build/dependency-programs/rattlebell__rattlevel/rattlevel');
const starterMigrationsPath = join(root, 'packages/rattlevel/bins/rattlevel/starters/common', MIGRATIONS_FILE);

// A part of each kind, with the files, the places of its lines, and texts that are due in each of the files. They are
// about a `Cabin`, a type that the tour does not have, since a policy finds its type by the name alone and is refused
// where two have it. The form `Cabin` is a second type of its name, so it comes behind the policy of the model. The
// handler has the same name, and the routes of both have to start. The tour lists its migrations and has no seeder, so
// the first seeder brings the list along. The second one is called as a module that no part right below src/ can be.
export const parts = [
  {
    words: ['model', 'Cabin', '--migration'],
    files: ['src/cabins.rt', 'src/migrations/create_cabins.rt'],
    places: ['modules', 'migration-modules', 'migrations'],
  },
  {
    words: ['migration', 'add_beds_to_cabins'],
    files: ['src/migrations/add_beds_to_cabins.rt'],
    places: ['migration-modules', 'migrations'],
  },
  {
    words: ['migration', 'clean_cabins'],
    files: ['src/migrations/clean_cabins.rt'],
    places: ['migration-modules', 'migrations'],
  },
  {
    words: ['seeder', 'Cabin'],
    files: ['src/seeders/cabin.rt', SEEDERS_FILE],
    places: ['modules', 'seeder-list'],
  },
  { words: ['seeder', 'Queue'], files: ['src/seeders/queue.rt'], places: ['seeder-modules', 'seeders'] },
  { words: ['handler', 'Cabin'], files: ['src/cabin_handlers.rt'], places: ['modules', 'routes'] },
  { words: ['job', 'OpenCabin'], files: ['src/open_cabin.rt'], places: ['modules', 'jobs'] },
  { words: ['mail', 'CabinMail'], files: ['src/cabin_mail.rt'], places: ['modules', 'packages'] },
  { words: ['command', 'CountCabins'], files: ['src/count_cabins.rt'], places: ['modules', 'commands'] },
  { words: ['event', 'CabinOpened'], files: ['src/cabin_opened.rt'], places: ['modules', 'listeners'] },
  {
    words: ['policy', 'Cabin', '--user', 'User'],
    files: ['src/cabin_policy.rt'],
    places: ['modules'],
    dueTexts: ['use crate::cabins::Cabin;', 'use crate::users::User;'],
  },
  {
    words: ['policy', 'APIKey', '--user', 'HTTPUser'],
    files: ['src/api_key_policy.rt'],
    places: ['modules'],
    dueTexts: [
      'use crate::standing_types::APIKey;',
      'use crate::standing_types::HTTPUser;',
      'pub enum APIKeyAction {',
    ],
  },
  {
    words: ['policy', 'Match', '--user', 'Repeat'],
    files: ['src/match_policy.rt'],
    places: ['modules'],
    dueTexts: ['use crate::standing_types::Match;', 'use crate::standing_types::Repeat;'],
  },
  {
    words: ['policy', 'Change', '--user', 'Action'],
    files: ['src/change_policy.rt'],
    places: ['modules'],
    dueTexts: ['use crate::standing_types::Change;', 'use crate::standing_types::Action;'],
  },
  { words: ['form', 'Cabin'], files: ['src/cabin.rt'], places: ['modules', 'routes'] },
  { words: ['test', 'Cabin'], files: ['src/cabin_checks.rt'], places: ['modules', 'checks'] },
  { words: ['middleware', 'CheckKey'], files: ['src/check_key.rt'], places: ['modules', 'middleware'] },
];

export const kinds = [...new Set(parts.map(({ words }) => words[0]))];

// Types of the application that a policy is for, though no new part may have such a name: two with an acronym in
// capitals, a word of the language, a name of the prelude, and two that the file of a policy has behind a path. The last
// one is refused, since the file brings in another type of this name.
const STANDING_TYPES_FILE = 'src/standing_types.rt';
const standingTypes = ['APIKey', 'HTTPUser', 'Match', 'Repeat', 'Change', 'Action', 'Access'];
const standingTypesModule = standingTypes.map((name) => `pub struct ${name};\n`).join('\n');

// The text of the copy that the lines of a place go before, so that several of them keep their order, or whose place
// the line takes. The file of the seeders is a made one.
const anchors = {
  modules: { file: MAIN_FILE, text: 'mod checks;' },
  routes: { file: ROUTES_FILE, text: 'routes.get("/", show_home);' },
  middleware: { file: ROUTES_FILE, text: 'routes.middleware(<Guard<Users>>::by_session());' },
  'migration-modules': { file: MIGRATIONS_FILE, text: 'mod create_users;' },
  migrations: { file: MIGRATIONS_FILE, text: '    ];' },
  'migration-list': {
    file: MAIN_FILE,
    text: '.commands(schema::commands(migrations::migrations, Vec::new))',
    isReplaced: true,
  },
  'seeder-modules': { file: SEEDERS_FILE, text: 'mod cabin;' },
  seeders: { file: SEEDERS_FILE, text: '    ]\n}' },
  'seeder-list': { file: MAIN_FILE, text: 'Vec::new', isReplaced: true },
  jobs: { file: 'src/news.rt', text: '.on(tell_user)' },
  listeners: { file: MAIN_FILE, text: '.on_stop(Databases::close)' },
  commands: { file: MAIN_FILE, text: '.commands(lone_commands())' },
  checks: { file: 'src/checks.rt', text: 'check_home(&client).await?;' },
};

export const editedFiles = [...new Set([MANIFEST_FILE, ...Object.values(anchors).map(({ file }) => file)])];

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
export const readAnswer = ({ words, files, places }, run) =>
{
  const call = describeCall(words);
  const answer = run.status === 0 ? parseJson(run.stdout) : undefined;

  if (!Array.isArray(answer?.lines))
  {
    return { lines: [], faults: [`${call}: gives no JSON with lines, but ${describeRun(run)}`] };
  }

  const faults = [];
  const saidPlaces = answer.lines.map(({ place }) => place);

  if (!isDeepStrictEqual(answer.files, files))
  {
    faults.push(`${call}: names the files ${JSON.stringify(answer.files)}, and due are ${JSON.stringify(files)}`);
  }

  if (!isDeepStrictEqual(saidPlaces, places))
  {
    faults.push(`${call}: gives lines for ${saidPlaces.join(', ')}, and due are ${places.join(', ')}`);
  }

  if (answer.lines.some(({ line }) => typeof line !== 'string'))
  {
    faults.push(`${call}: gives a line that is no text, in ${JSON.stringify(answer.lines)}`);
  }

  if (!isGuide(answer.guide))
  {
    faults.push(`${call}: gives no guide that a README of a package has, but ${JSON.stringify(answer.guide)}`);
  }

  return { lines: faults.length === 0 ? answer.lines : [], faults };
};

// The faults of the text of a made file: a placeholder that is left, and a due text that is missing.
export const findTextFaults = (file, text, dueTexts = []) => [
  ...[...text.matchAll(/\$\w+/gu)].map(([placeholder]) => `${file}: still holds the placeholder ${placeholder}`),
  ...dueTexts.filter((dueText) => !text.includes(dueText)).map((dueText) => `${file}: does not hold "${dueText}"`),
];

// What a line changes in the copy: a text of a file, and what stands in its place.
const buildEdit = ({ place, line }) =>
{
  if (place === 'packages')
  {
    // The tour depends on the package of the mail already, so the line that adds it leaves the manifest as it is.
    const text = `"rattlebell__${line.match(/^bell add @rattlebell\/(\w+)$/u)?.[1] ?? line}"`;

    return { place, file: MANIFEST_FILE, text, replacement: text };
  }

  const { file, text, isReplaced = false } = anchors[place];

  return { place, file, text, replacement: isReplaced ? line : `${line}\n${text}` };
};

// Puts the lines, each with its place, into the texts of the copy, by their files. Gives the new texts, and a fault for
// each text of the copy that is not there exactly once.
export const placeLines = (texts, lines) =>
{
  const placedTexts = new Map(texts);
  const faults = [];

  for (const { place, file, text, replacement } of lines.map(buildEdit))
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
  { words: ['job', 'Schema'], status: 2, saidTexts: [USAGE, '`schema`'] },
  { words: ['command', 'Serve'], status: 2, saidTexts: [USAGE, '`serve`'] },
  { words: ['command', 'Help'], status: 2, saidTexts: [USAGE, '`help`'] },
  { words: ['command', 'Test'], status: 2, saidTexts: [USAGE, '`test`'] },
  { words: ['job', 'CloseCabin', '--migration'], status: 2, saidTexts: [USAGE, '--migration'] },
  { words: ['model', 'Tent', '--user', 'User'], status: 2, saidTexts: [USAGE, '--user'] },
  { words: ['policy', 'Cabin'], status: 2, saidTexts: [USAGE, '--user'] },
  { words: ['policy', 'Tent', '--user', 'User'], status: 1, saidTexts: ['Tent'] },
  // The file names each of these types for its own use, `Log` by way of the prelude.
  { words: ['event', 'Listeners'], status: 1, saidTexts: ['`Listeners`'] },
  { words: ['job', 'Log'], status: 1, saidTexts: ['`Log`'] },
  { words: ['policy', 'Access', '--user', 'User'], status: 1, saidTexts: ['`Access`'] },
  { words: ['model', 'Cabin'], status: 1, saidTexts: ['src/cabins.rt'] },
  { words: ['migration', 'create_walks'], status: 1, saidTexts: ['src/migrations/create_walks.rt'] },
];

const LATER_MIGRATION = '2999_12_31_close_cabins';
const laterModule = `pub fn migration() -> Migration {
    Migration::new("${LATER_MIGRATION}", up, down)
}
`;

const readCopyFile = (file) => readFileSync(join(copyFolder, file), 'utf8');

const removeCopyFile = (file) => rmSync(join(copyFolder, file), { force: true });

const readSources = () => readFiles('.rattlebell/made/src/**/*.rt');

const makeCopy = () =>
{
  rmSync(copyFolder, { recursive: true, force: true });
  mkdirSync(copyFolder, { recursive: true });

  for (const name of [MANIFEST_FILE, 'rattlebell.lock', 'src', 'views', 'public'])
  {
    cpSync(join(root, 'examples', 'tour', name), join(copyFolder, name), { recursive: true });
  }

  copyFileSync(join(root, 'tests', 'made', 'made_checks.rt'), join(copyFolder, 'src', 'made_checks.rt'));
  writeFileSync(join(copyFolder, STANDING_TYPES_FILE), standingTypesModule);
};

// Makes each part, and gives the lines of them all, and the faults.
const makeParts = (runBell, runMake) =>
{
  const answers = parts.map((part, index) =>
  {
    // The first call goes the way of a user, and builds the program that the calls after it start.
    const run = index === 0 ? runBell('run', 'make', ...part.words, '--json') : runMake([...part.words, '--json']);
    const { lines, faults } = readAnswer(part, run);

    return {
      lines,
      faults:
        faults.length > 0
          ? faults
          : part.files.flatMap((file) => findTextFaults(file, readCopyFile(file), part.dueTexts)),
    };
  });

  return { lines: answers.flatMap(({ lines }) => lines), faults: answers.flatMap(({ faults }) => faults) };
};

// The faults of each refused call, which has to leave every source as it was.
const checkRefusals = (runMake, refusedCalls) =>
  refusedCalls.flatMap((refusal) =>
  {
    const sources = readSources();
    const faults = findRefusalFaults(refusal, runMake(refusal.words));

    return isDeepStrictEqual(readSources(), sources)
      ? faults
      : [...faults, `${describeCall(refusal.words)}: is refused, but changes a file below src/`];
  });

const checkOrder = (runMake) =>
{
  const file = 'src/migrations/paint_cabins.rt';
  const laterFile = 'src/migrations/close_cabins.rt';
  const part = { words: ['migration', 'paint_cabins'], files: [file], places: ['migration-modules', 'migrations'] };

  writeFileSync(join(copyFolder, laterFile), laterModule);

  const { faults } = readAnswer(part, runMake([...part.words, '--json']));
  const orderFaults = faults.length > 0 ? faults : findOrderFaults(file, readCopyFile(file), LATER_MIGRATION);

  removeCopyFile(laterFile);
  removeCopyFile(file);

  return orderFaults;
};

// Makes a migration while the copy has no list of them. The list that comes with it has to be the one of a new project,
// which scripts/check-new-projects.mjs builds. Gives the line by which the application takes that list, for the copy to
// compile in the place of its own, and the faults.
const checkFirstMigration = (runMake) =>
{
  const file = 'src/migrations/create_users.rt';
  const part = {
    words: ['migration', 'create_users'],
    files: [file, MIGRATIONS_FILE],
    places: ['modules', 'migration-list'],
  };
  const folderPath = join(copyFolder, MIGRATIONS_FOLDER);
  const listPath = join(copyFolder, MIGRATIONS_FILE);
  const heldFolderPath = join(copyFolder, 'held-migrations');
  const heldListPath = join(copyFolder, 'held-migrations.rt');

  renameSync(folderPath, heldFolderPath);
  renameSync(listPath, heldListPath);

  // A file in the place of the folder fails the second of the two files that this call writes, behind the model.
  writeFileSync(folderPath, '');

  const blockedCall = { words: ['model', 'Tent', '--migration'], status: 1, saidTexts: [MIGRATIONS_FOLDER] };
  const blockedFaults = checkRefusals(runMake, [blockedCall]);

  rmSync(folderPath);

  const { lines, faults } = readAnswer(part, runMake([...part.words, '--json']));
  const listFaults =
    faults.length > 0 || readCopyFile(MIGRATIONS_FILE) === readFileSync(starterMigrationsPath, 'utf8')
      ? []
      : [`${MIGRATIONS_FILE}: a new one is not that of ${starterMigrationsPath}`];

  rmSync(folderPath, { recursive: true, force: true });
  rmSync(listPath, { force: true });
  renameSync(heldFolderPath, folderPath);
  renameSync(heldListPath, listPath);

  return {
    lines: lines.filter(({ place }) => place === 'migration-list'),
    faults: [...blockedFaults, ...faults, ...listFaults],
  };
};

const checkMake = (bell, isStartedDirectly) =>
{
  // The script of the copy calls bell by its name.
  process.env.PATH = `${dirname(bell)}${delimiter}${process.env.PATH}`;

  const runBell = (...bellArguments) => runProgram(bell, copyFolder, bellArguments);

  makeCopy();

  const install = runBell('install', '--frozen-lockfile');

  if (install.status !== 0)
  {
    return [`${copyFolder}: the install fails: ${describeRun(install)}`];
  }

  const makeDirectly = (words, folder) => runProgram(programPath, folder, ['make', ...words]);
  // Where bell starts the program, it does so in a container, which takes longer for each call.
  const runMake = (words) =>
    isStartedDirectly ? makeDirectly(words, copyFolder) : runBell('run', 'rattlevel', 'make', ...words);
  const { lines: madeLines, faults: makeFaults } = makeParts(runBell, runMake);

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
  const { lines: firstLines, faults: firstFaults } = checkFirstMigration(runMake);
  const callFaults = [
    ...findListFaults(runMake([])),
    ...findKindFaults(runMake(['--json'])),
    ...checkRefusals(runMake, refusals),
    ...outsideFaults,
    ...checkOrder(runMake),
    ...firstFaults,
  ];

  const { texts, faults: placeFaults } = placeLines(new Map(editedFiles.map((file) => [file, readCopyFile(file)])), [
    { place: 'modules', line: 'mod standing_types;' },
    { place: 'modules', line: 'mod made_checks;' },
    { place: 'checks', line: 'crate::made_checks::check(&handle, &config).await?;' },
    ...firstLines,
    ...madeLines,
  ]);

  for (const [file, text] of texts)
  {
    writeFileSync(join(copyFolder, file), text);
  }

  return [...callFaults, ...placeFaults];
};

if (import.meta.main)
{
  const { paths: [bell], givenOptions } = readArguments(['bell'], [byBellOption]);
  const faults = checkMake(bell, !givenOptions.includes(byBellOption));

  reportFaults(faults);

  if (faults.length === 0)
  {
    console.log(`check-make.mjs: ${parts.length} parts are made in ${copyFolder}`);
  }
}
