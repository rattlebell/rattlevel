import assert from 'node:assert/strict';
import { it } from 'node:test';

import { withTestScript } from './release/test-repository.mjs';

// One test: the script, by its name, judges a checkout with these files. It prints these fault lines and no other, and
// passes when there is none.
export const itJudgesFiles = (script, name, files, faultLines) =>
{
  it(name, async () =>
  {
    const run = await withTestScript(files, [process.execPath, `scripts/${script}`], {}, ({ waitForExit }) =>
      waitForExit(),
    );

    assert.deepEqual(run, {
      status: faultLines.length > 0 ? 1 : 0,
      stdout: '',
      stderr: faultLines.map((line) => `${line}\n`).join(''),
    });
  });
};
