// Holds each program in tests/refused to the errors its comments name, with the path of bell as its argument: a line
// that ends in `//~ <text>` is refused, by errors that all hold the text, and no other line is refused. So what a type
// of a package keeps out stays out. Each program builds in place of src/main.rt, with the manifest and the lock of the
// test program, in the folder .rattlebell of the root, which no commit holds. Exit 0 is a pass.
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { installBellProject } from './bell-project.mjs';
import { readFiles, reportFaults, root } from './root-check.mjs';

const [bellArgument] = process.argv.slice(2);

if (bellArgument === undefined)
{
  throw new Error('usage: node scripts/check-refused.mjs <bell>');
}

// Beside tests/, so that the paths of the manifest and the lock lead to the packages from here too. The project of
// check-make.mjs lies below this folder and goes when this script empties it.
const projectFolder = join(root, '.rattlebell');
const programPath = join(projectFolder, 'src', 'main.rt');

const fillProject = () =>
{
  mkdirSync(join(projectFolder, 'src'));

  for (const file of ['rattlebell.json', 'rattlebell.lock'])
  {
    copyFileSync(join(root, 'tests', file), join(projectFolder, file));
  }
};

// The compiler gives some errors a code, as in `error[missing-arm]: this match has no arm for some values`.
const parseErrors = (output) =>
{
  const matches = output.matchAll(/^error(?:\[[^\]]+\])?: (.*)\n +--> .*\/src\/main\.rt:(\d+):\d+$/gmu);

  return [...matches].map(([, message, line]) => ({ line: Number(line), message: message }));
};

// The texts that the comments of a program name, by the number of their line.
const parseDueTexts = (program) =>
{
  const lines = program.split('\n').map((line, index) => [index + 1, line.split('//~ ')[1]]);

  return new Map(lines.filter(([, text]) => text !== undefined));
};

const findFaults = (runBell, { file, text: program }) =>
{
  const dueTexts = parseDueTexts(program);

  if (dueTexts.size === 0)
  {
    return [`${file}: names no error`];
  }

  writeFileSync(programPath, program);

  const build = runBell('build');

  if (build.status === 0)
  {
    return [`${file}: builds`];
  }

  const output = build.stdout + build.stderr;
  const errors = parseErrors(output);

  if (errors.length === 0)
  {
    return [`${file}: fails without an error in the program:\n${output}`];
  }

  const missing = [...dueTexts].filter(([dueLine]) => !errors.some(({ line }) => line === dueLine));
  const unexpected = errors.filter(
    ({ line, message }) => !dueTexts.has(line) || !message.includes(dueTexts.get(line)),
  );

  return [
    ...missing.map(([line, text]) => `${file}:${line}: not refused with "${text}"`),
    ...unexpected.map(({ line, message }) =>
    {
      const dueText = dueTexts.has(line) ? `, and due is "${dueTexts.get(line)}"` : '';

      return `${file}:${line}: refused with "${message}"${dueText}`;
    }),
  ];
};

const checkRefused = () =>
{
  const programs = readFiles('tests/refused/**/*.rt');

  const runBell = installBellProject({
    bell: bellArgument,
    folder: projectFolder,
    fillFolder: fillProject,
    installArguments: ['--frozen-lockfile'],
  });
  const faults = programs.flatMap((program) => findFaults(runBell, program));

  reportFaults(faults);

  if (faults.length === 0)
  {
    console.log(`check-refused.mjs: ${programs.length} programs are refused as they say`);
  }
};

checkRefused();
