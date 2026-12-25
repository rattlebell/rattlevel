// What the scripts share that judge the files of the checkout they stand in: its root, how they read its files, and how
// they tell the faults.
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const root = join(import.meta.dirname, '..');

// Each file below the root that one of the patterns names, in the order of the paths.
export const readFiles = (patterns) =>
  globSync(patterns, { cwd: root })
    .sort()
    .map((file) => ({ file, text: readFileSync(join(root, file), 'utf8') }));

// Prints each fault on the standard error. The process then ends with 1 where there is one, and else with 0.
export const reportFaults = (faults) =>
{
  for (const fault of faults)
  {
    console.error(fault);
  }

  if (faults.length > 0)
  {
    process.exitCode = 1;
  }
};
