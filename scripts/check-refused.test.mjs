import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { withTestRepository, writeTestFiles } from './release/test-repository.mjs';

// A bell that refuses a manifest or a lock whose path leads to no package, an install that may change the lock, and
// each program with the errors it holds behind `//! `.
const bell = `#!/usr/bin/env node
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

if (process.argv[2] === 'build')
{
  const lines = readFileSync('src/main.rt', 'utf8').split('\\n').filter((line) => line.startsWith('//! '));

  for (const line of lines)
  {
    const [number, message] = line.slice(4).split(': ');

    console.error(\`error: \${message}\\n   --> /project/src/main.rt:\${number}:5\\n\`);
  }

  process.exit(lines.length > 0 ? 1 : 0);
}

const { dependencies } = JSON.parse(readFileSync('rattlebell.json', 'utf8'));
const { packages } = JSON.parse(readFileSync('rattlebell.lock', 'utf8'));
const hasPackages = [dependencies, packages].every((entries) =>
  existsSync(join(entries.rattlebell__hex.path, 'rattlebell.json')),
);

process.exit(process.argv.includes('--frozen-lockfile') && hasPackages ? 0 : 1);
`;

const checkProgram = (program) => withTestRepository(async (repositoryFolder) =>
{
  const packages = { rattlebell__hex: { path: '../packages/hex' } };

  await writeTestFiles(repositoryFolder, {
    'node_modules/.bin/bell': bell,
    'packages/hex/rattlebell.json': '{}',
    'tests/rattlebell.json': JSON.stringify({ dependencies: packages }),
    'tests/rattlebell.lock': JSON.stringify({ packages: packages }),
    'tests/refused/hex/program.rt': program,
  });

  const run = spawnSync(process.execPath, [join(repositoryFolder, 'scripts', 'check-refused.mjs')], {
    encoding: 'utf8',
  });

  return { status: run.status, stderr: run.stderr };
});

describe('check-refused.mjs', () =>
{
  it('passes a program that is refused as its comments say', async () =>
  {
    const run = await checkProgram(
      'one(); //~ no `one`\ntwo(); //~ no `two`\n//! 1: no `one` here\n//! 2: no `two` here\n',
    );

    assert.deepEqual(run, { status: 0, stderr: '' });
  });

  it('names a second error on a line that names one', async () =>
  {
    const run = await checkProgram('one(); //~ no `one`\n//! 1: no `one` here\n//! 1: no `other` here\n');

    assert.deepEqual(run, {
      status: 1,
      stderr: 'refused/hex/program.rt:1: refused with "no `other` here", and due is "no `one`"\n',
    });
  });

  it('names a line that is refused without a comment, and one that is not refused', async () =>
  {
    const run = await checkProgram('one(); //~ no `one`\ntwo();\n//! 2: no `two` here\n');

    assert.deepEqual(run, {
      status: 1,
      stderr:
        'refused/hex/program.rt:1: not refused with "no `one`"\n' +
        'refused/hex/program.rt:2: refused with "no `two` here"\n',
    });
  });

  it('names a program that builds', async () =>
  {
    assert.deepEqual(await checkProgram('one(); //~ no `one`\n'), {
      status: 1,
      stderr: 'refused/hex/program.rt: builds\n',
    });
  });

  it('names a program without a comment', async () =>
  {
    assert.deepEqual(await checkProgram('one();\n//! 1: no `one` here\n'), {
      status: 1,
      stderr: 'refused/hex/program.rt: names no error\n',
    });
  });
});
