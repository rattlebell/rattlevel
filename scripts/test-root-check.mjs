import assert from 'node:assert/strict';
import { it } from 'node:test';

import { withTestScript } from './release/test-repository.mjs';

// One test: the script, by its name and with these arguments, judges a checkout with these files. It prints these fault
// lines and no other, and passes when there is none.
export const itJudgesFiles = (script, name, files, faultLines, scriptArguments = []) =>
{
  it(name, async () =>
  {
    const run = await withTestScript(files, [process.execPath, `scripts/${script}`, ...scriptArguments]);

    assert.deepEqual(run, {
      status: faultLines.length > 0 ? 1 : 0,
      stdout: '',
      stderr: faultLines.map((line) => `${line}\n`).join(''),
    });
  });
};

// The same for the tests of one script that each change a part of one checkout: a test names only the files it lays in
// place of those, or beside them.
export const buildJudge = (script, checkoutFiles) => (name, files, faultLines) =>
  itJudgesFiles(script, name, { ...checkoutFiles, ...files }, faultLines);
