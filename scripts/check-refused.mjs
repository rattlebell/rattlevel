// Holds each program in tests/refused to the errors its comments name, with the path of bell as its argument: a line
// that ends in `//~ <text>` is refused, by errors that all hold the text, and no other line is refused. So what a type
// of a package keeps out stays out. Each program builds in place of src/main.rt, with the manifest and the lock of the
// test program, in the folder .rattlebell of the root, which no commit holds. Exit 0 is a pass.
import { spawnSync } from 'node:child_process';
import { copyFileSync, globSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { reportFaults, root } from './root-check.mjs';

const [bellArgument] = process.argv.slice(2);

if (bellArgument === undefined)
{
  throw new Error('usage: node scripts/check-refused.mjs <bell>');
}

// Bell runs in the folder of the project, where a relative path of the caller would lead elsewhere.
const bellPath = resolve(bellArgument);
const testsFolder = join(root, 'tests');
// Beside tests/, so that the paths of the manifest and the lock lead to the packages from here too.
const projectFolder = join(root, '.rattlebell');
const programPath = join(projectFolder, 'src', 'main.rt');

const runBell = (...bellArguments) =>
{
  const run = spawnSync(bellPath, bellArguments, { cwd: projectFolder, encoding: 'utf8' });

  if (run.error)
  {
    throw run.error;
  }

  return { hasPassed: run.status === 0, output: run.stdout + run.stderr };
};

const installProject = () =>
{
  rmSync(projectFolder, { recursive: true, force: true });
  mkdirSync(join(projectFolder, 'src'), { recursive: true });

  for (const file of ['rattlebell.json', 'rattlebell.lock'])
  {
    copyFileSync(join(testsFolder, file), join(projectFolder, file));
  }

  for (const bellArguments of [['toolchain', 'install'], ['install']])
  {
    const install = runBell(...bellArguments, '--frozen-lockfile');

    if (!install.hasPassed)
    {
      throw new Error(`the install failed in ${projectFolder}:\n${install.output}`);
    }
  }
};

const parseErrors = (output) =>
{
  const matches = output.matchAll(/^error: (.*)\n +--> .*\/src\/main\.rt:(\d+):\d+$/gmu);

  return [...matches].map(([, message, line]) => ({ line: Number(line), message: message }));
};

// The texts that the comments of a program name, by the number of their line.
const parseDueTexts = (source) =>
{
  const lines = source.split('\n').map((line, index) => [index + 1, line.split('//~ ')[1]]);

  return new Map(lines.filter(([, text]) => text !== undefined));
};

const findFaults = (file) =>
{
  const source = readFileSync(join(testsFolder, file), 'utf8');
  const dueTexts = parseDueTexts(source);

  if (dueTexts.size === 0)
  {
    return [`${file}: names no error`];
  }

  copyFileSync(join(testsFolder, file), programPath);

  const build = runBell('build');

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
  const files = globSync('refused/**/*.rt', { cwd: testsFolder }).sort();

  installProject();

  const faults = files.flatMap(findFaults);

  reportFaults(faults);

  if (faults.length === 0)
  {
    console.log(`check-refused.mjs: ${files.length} programs are refused as they say`);
  }
};

checkRefused();
