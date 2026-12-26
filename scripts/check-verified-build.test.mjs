import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { withTestScript } from './release/test-repository.mjs';

// Prints what it is asked for, and the main.rt it checks, then does what the file in src/ that has the name of the
// command says.
const bell = `#!/bin/sh
echo "bell $*"
[ "$1" != check ] || cat src/main.rt
[ ! -f "src/$1" ] || . "./src/$1"
`;

// The bell a checkout pins, as pnpm installs it.
const installedBell = {
  'package.json': '{ "devDependencies": { "rattlebell": "1.1.0" } }',
  'node_modules/.bin/bell': bell,
  'node_modules/rattlebell/package.json': '{ "version": "1.1.0" }',
};

// Four modules of tests, and support, which they share.
const testModules = ['big', 'middle', 'small', 'tiny'];
const mainLines = [
  'mod big;',
  'mod middle;',
  'mod small;',
  'mod support;',
  'mod tiny;',
  'fn main() {',
  '    big::run();',
  '    middle::run();',
  '    small::run();',
  '    tiny::run();',
  '    support::end(small::COUNT);',
  '}',
];

const checkoutFiles = {
  ...installedBell,
  'tests/rattlebell.json': '{}',
  'tests/rattlebell.lock': '{}',
  'tests/src/main.rt': `${mainLines.join('\n')}\n`,
  'tests/src/big.rt': '/'.repeat(40),
  'tests/src/middle.rt': '/'.repeat(10),
  'tests/src/middle/part.rt': '/'.repeat(20),
  'tests/src/small.rt': '/'.repeat(20),
  'tests/src/support.rt': '/'.repeat(90),
  'tests/src/tiny.rt': '/'.repeat(10),
  'examples/first/src/main.rt': `// first ${'/'.repeat(30)}\n`,
  'examples/second/src/main.rt': '// second\n',
  'examples/third/src/main.rt': '// third\n',
};

const checkVerifiedBuild = (scriptArguments, files) =>
  withTestScript(files, ['scripts/check-verified-build.sh', ...scriptArguments], {}, ({ waitForExit }) => waitForExit());

// What the script prints for a program with this main.rt whose check gets these arguments.
const describeCheck = (program, programLines, checkArguments = '') => [
  `check-verified-build.sh: ${program}`,
  'bell install --frozen-lockfile',
  `bell check${checkArguments}`,
  ...programLines,
];

const describeExample = (name, checkArguments) =>
  describeCheck(`examples/${name}`, [checkoutFiles[`examples/${name}/src/main.rt`].trimEnd()], checkArguments);

const describeTests = (names, checkArguments) =>
{
  const otherModules = testModules.filter((module) => !names.includes(module));
  const keptLines = mainLines.filter((line) => !otherModules.some((module) => line.includes(module)));

  return [
    `check-verified-build.sh: the tests of ${names.join(' ')}`,
    ...describeCheck('.share-of-tests', keptLines, checkArguments),
  ];
};

const readLines = (stdout) => stdout.trimEnd().split('\n');

describe('check-verified-build.sh', () =>
{
  const testCases = [
    { asked: ['1/2'], names: ['big', 'tiny'] },
    { asked: ['2/2'], names: ['middle', 'small'] },
    { asked: ['1/1'], names: ['big', 'middle', 'small', 'tiny'] },
    { asked: ['tiny', 'middle'], names: ['tiny', 'middle'] },
  ];

  for (const { asked, names } of testCases)
  {
    it(`checks the test program with ${names.join(', ')} alone for ${asked.join(' ')}`, async () =>
    {
      const { status, stdout } = await checkVerifiedBuild(['tests', ...asked, '--timeout', '1800'], checkoutFiles);

      assert.equal(status, 0);
      assert.deepEqual(readLines(stdout), describeTests(names, ' --timeout 1800'));
    });
  }

  const exampleCases = [
    { asked: ['1/2'], names: ['first'] },
    { asked: ['2/2'], names: ['second', 'third'] },
    { asked: ['third', 'first'], names: ['third', 'first'] },
  ];

  for (const { asked, names } of exampleCases)
  {
    it(`checks the examples ${names.join(', ')} for ${asked.join(' ')}`, async () =>
    {
      const { status, stdout } = await checkVerifiedBuild(['examples', ...asked, '--timeout', '1800'], checkoutFiles);

      assert.equal(status, 0);
      assert.deepEqual(readLines(stdout), names.flatMap((name) => describeExample(name, ' --timeout 1800')));
    });
  }

  it('takes nothing from the share of a call before', async () =>
  {
    const { status, stdout } = await checkVerifiedBuild(['tests', 'tiny'], {
      ...checkoutFiles,
      '.share-of-tests/src/check': 'exit 2\n',
    });

    assert.equal(status, 0);
    assert.deepEqual(readLines(stdout), describeTests(['tiny']));
  });

  it('checks each program behind one that failed, and exits with the status of the first', async () =>
  {
    const { status, stdout } = await checkVerifiedBuild(['examples', '1/1'], {
      ...checkoutFiles,
      'examples/first/src/check': 'exit 3\n',
      'examples/second/src/install': 'exit 1\n',
    });

    assert.equal(status, 3);
    assert.deepEqual(readLines(stdout), [
      ...describeExample('first'),
      ...describeExample('second').slice(0, 2),
      ...describeExample('third'),
    ]);
  });

  it('starts no further check after Ctrl-C, which bell itself outlives', async () =>
  {
    const { status, stdout } = await checkVerifiedBuild(['examples', '1/1'], {
      ...checkoutFiles,
      'examples/first/src/check': "trap '' INT\nkill -INT 0\necho 'its verdict'\nexit 3\n",
    });

    assert.equal(status, 130);
    assert.deepEqual(readLines(stdout), [...describeExample('first'), 'its verdict']);
  });

  it('checks on a machine without GNU time', async () =>
  {
    const { status, stdout, stderr } = await checkVerifiedBuild(['examples', 'second'], {
      ...checkoutFiles,
      'examples/second/src/check': 'exit 2\n',
      'bin/time': '#!/bin/sh\nexit 1\n',
    });

    assert.deepEqual({ status, stderr }, { status: 2, stderr: '' });
    assert.deepEqual(readLines(stdout), describeExample('second'));
  });

  const refusedCases = [
    { asked: [], text: /usage: scripts\/check-verified-build\.sh tests\|examples/u },
    { asked: ['packages/hex'], text: /usage: scripts\/check-verified-build\.sh tests\|examples/u },
    { asked: ['tests'], text: /tests: give a share, such as 1\/5, or some of big, middle, small, tiny/u },
    { asked: ['tests', '--timeout', '1800'], text: /tests: give a share/u },
    { asked: ['tests', 'support'], text: /tests: there is no support/u },
    { asked: ['tests', '5/5'], text: /tests: the share 5\/5 holds nothing/u },
    { asked: ['tests', '3/2'], text: /tests: the share 3\/2 holds nothing/u },
    { asked: ['examples', 'second', 'fourth'], text: /examples: there is no fourth/u },
  ];

  for (const { asked, text } of refusedCases)
  {
    it(`refuses to check "${asked.join(' ')}", before any install`, async () =>
    {
      const { status, stdout, stderr } = await checkVerifiedBuild(asked, checkoutFiles);

      assert.deepEqual({ status, stdout }, { status: 1, stdout: '' });
      assert.match(stderr, text);
    });
  }

  it('refuses a bell of another version than package.json pins', async () =>
  {
    const { status, stdout, stderr } = await checkVerifiedBuild(['tests', '1/1'], {
      ...checkoutFiles,
      'node_modules/rattlebell/package.json': '{ "version": "0.3.0" }',
    });

    assert.deepEqual({ status, stdout }, { status: 1, stdout: '' });
    assert.match(stderr, /bell 0\.3\.0 is installed, but package\.json pins 1\.1\.0/u);
  });
});
