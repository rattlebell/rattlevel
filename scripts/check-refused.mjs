// Holds each program in tests/refused to the errors its comments name, with the path of bell as its argument: a line
// that ends in `//~ <text>` is refused, by errors that all hold the text, and no other line is refused. So what a type
// of a package keeps out stays out. Each program builds in place of src/main.rt in the folder .rattlebell of the root,
// an installed project that scripts/check.sh makes and no commit holds. Exit 0 is a pass.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { readFiles, reportFaults, root } from './root-check.mjs';

const [bellArgument] = process.argv.slice(2);

if (bellArgument === undefined)
{
  throw new Error('usage: node scripts/check-refused.mjs <bell>');
}

// Bell runs in the folder of the project, where a relative path of the caller would lead elsewhere.
const bellPath = resolve(bellArgument);
const projectFolder = join(root, '.rattlebell');

const buildProgram = (program) =>
{
  writeFileSync(join(projectFolder, 'src', 'main.rt'), program);

  const run = spawnSync(bellPath, ['build'], { cwd: projectFolder, encoding: 'utf8' });

  if (run.error)
  {
    throw run.error;
  }

  return { hasPassed: run.status === 0, output: run.stdout + run.stderr };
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

const findFaults = ({ file, text: program }) =>
{
  const dueTexts = parseDueTexts(program);

  if (dueTexts.size === 0)
  {
    return [`${file}: names no error`];
  }

  const build = buildProgram(program);

  if (build.hasPassed)
  {
    return [`${file}: builds`];
  }

  const errors = parseErrors(build.output);

  if (errors.length === 0)
  {
    return [`${file}: fails without an error in the program:\n${build.output}`];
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
  const faults = programs.flatMap(findFaults);

  reportFaults(faults);

  if (faults.length === 0)
  {
    console.log(`check-refused.mjs: ${programs.length} programs are refused as they say`);
  }
};

checkRefused();
