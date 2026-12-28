// A project of bell in a folder of its own, which a script fills, builds, and throws away.
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

// Empties the folder, has the caller fill it, and installs there with the arguments. Returns what runs bell in the
// folder, as `{ status, stdout, stderr }`. An install that fails is an error that holds the output, and so is a bell
// that does not start.
export const installBellProject = ({ bell, folder, fillFolder, installArguments }) =>
{
  // Bell runs in the folder of the project, where a relative path of the caller would lead elsewhere.
  const bellPath = resolve(bell);

  const runBell = (...bellArguments) =>
  {
    const run = spawnSync(bellPath, bellArguments, { cwd: folder, encoding: 'utf8' });

    if (run.error)
    {
      throw run.error;
    }

    return { status: run.status, stdout: run.stdout, stderr: run.stderr };
  };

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
