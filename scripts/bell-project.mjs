// A project of bell in a folder of its own, which a script fills, builds, and throws away.
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

// Runs the program at the path in the folder, and gives `{ status, stdout, stderr }`. One that does not start is an
// error.
export const runProgram = (programPath, programArguments, folder) =>
{
  const { error, status, stdout, stderr } = spawnSync(programPath, programArguments, { cwd: folder, encoding: 'utf8' });

  if (error)
  {
    throw error;
  }

  return { status, stdout, stderr };
};

// Empties the folder, has the caller fill it, and installs there with the arguments. Returns what runs bell in the
// folder, as `runProgram` does. An install that fails is an error that holds the output.
export const installBellProject = ({ bell, folder, fillFolder, installArguments }) =>
{
  // Bell runs in the folder of the project, where a relative path of the caller would lead elsewhere.
  const bellPath = resolve(bell);
  const runBell = (...bellArguments) => runProgram(bellPath, bellArguments, folder);

  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  fillFolder();

  const install = runBell('install', ...installArguments);

  if (install.status !== 0)
  {
    throw new Error(`the install failed in ${folder}:\n${install.stdout}${install.stderr}`);
  }

  return runBell;
};
