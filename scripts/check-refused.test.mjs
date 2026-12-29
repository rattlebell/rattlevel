import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { withTestScript } from './release/test-repository.mjs';

// A bell whose build refuses each program with the errors it holds behind `//! `.
const bell = `#!/usr/bin/env node
const { readFileSync } = require('node:fs');

const lines = readFileSync('src/main.rt', 'utf8').split('\\n').filter((line) => line.startsWith('//! '));

for (const line of lines)
{
  const [place, message] = line.slice(4).split(': ');
  const [number, code = ''] = place.split(/(?=\\[)/u);

  console.error(\`error\${code}: \${message}\\n   --> /project/src/main.rt:\${number}:5\\n\`);
}

process.exit(lines.length > 0 ? 1 : 0);
`;

const checkProgram = async (program) =>
{
  const files = {
    'bin/bell': bell,
    // The project that scripts/check.sh makes, whose main.rt each program replaces.
    '.rattlebell/src/main.rt': '',
    'tests/refused/hex/program.rt': program,
  };

  const command = [process.execPath, 'scripts/check-refused.mjs', 'bin/bell'];
  const { status, stderr } = await withTestScript(files, command);

  return { status, stderr };
};

describe('check-refused.mjs', () =>
{
  it('passes a program that is refused as its comments say', async () =>
  {
    const run = await checkProgram(
      'one(); //~ no `one`\ntwo(); //~ no `two`\n//! 1: no `one` here\n//! 2: no `two` here\n',
    );

    assert.deepEqual(run, { status: 0, stderr: '' });
  });

  it('takes an error that has a code', async () =>
  {
    const run = await checkProgram('one(); //~ no `one`\n//! 1[missing-one]: no `one` here\n');

    assert.deepEqual(run, { status: 0, stderr: '' });
  });

  it('names a second error on a line that names one', async () =>
  {
    const run = await checkProgram('one(); //~ no `one`\n//! 1: no `one` here\n//! 1: no `other` here\n');

    assert.deepEqual(run, {
      status: 1,
      stderr: 'tests/refused/hex/program.rt:1: refused with "no `other` here", and due is "no `one`"\n',
    });
  });

  it('names a line that is refused without a comment, and one that is not refused', async () =>
  {
    const run = await checkProgram('one(); //~ no `one`\ntwo();\n//! 2: no `two` here\n');

    assert.deepEqual(run, {
      status: 1,
      stderr:
        'tests/refused/hex/program.rt:1: not refused with "no `one`"\n' +
        'tests/refused/hex/program.rt:2: refused with "no `two` here"\n',
    });
  });

  it('names a program that builds', async () =>
  {
    assert.deepEqual(await checkProgram('one(); //~ no `one`\n'), {
      status: 1,
      stderr: 'tests/refused/hex/program.rt: builds\n',
    });
  });

  it('names a program without a comment', async () =>
  {
    assert.deepEqual(await checkProgram('one();\n//! 1: no `one` here\n'), {
      status: 1,
      stderr: 'tests/refused/hex/program.rt: names no error\n',
    });
  });

  it('says how to call it where the path of bell is missing', async () =>
  {
    const { status, stderr } = await withTestScript({}, [process.execPath, 'scripts/check-refused.mjs']);

    assert.equal(status, 1);
    assert.match(stderr, /^Error: usage: node scripts\/check-refused\.mjs <bell>$/mu);
  });
});
