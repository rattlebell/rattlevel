import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildInstalledBell, withTestScript } from './release/test-repository.mjs';

// Prints what it is asked for, and the main.rt it checks, then does what the file in src/ that has the name of the
// command says.
const bell = `#!/bin/sh
echo "bell $*"
[ "$1" != check ] || cat src/main.rt
[ ! -f "src/$1" ] || . "./src/$1"
`;

// In place of the script that lays a package out: it copies the package, and fails on one that holds a file unpackable.
const layOutPackage = `import { cpSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const [bell, packageFolder, folder] = process.argv.slice(2);
const checkout = join(import.meta.dirname, '..');

console.log('lay out ' + relative(checkout, packageFolder) + ' with ' + relative(checkout, bell));

if (existsSync(join(packageFolder, 'unpackable')))
{
  process.exit(1);
}

cpSync(packageFolder, folder, { recursive: true });
`;

// Four modules of tests, and support, which they share.
const testModules = ['big', 'middle', 'small', 'tiny'];
const mainLines = [
  'mod big;',
  'mod middle;',
  'mod small;',
  'mod support; // for big and small',
  'mod tiny;',
  'fn main() {',
  '    big::run();',
  '    middle::run();',
  '    small::run();',
  '    tiny::run();',
  '    support::end(small::COUNT);',
  '}',
];

// The test program depends on every package by its path, and a package on another one by a path from its own folder.
// Neither has to list the dependencies of the other one, and only a program can waive the proof of one.
const testManifest = {
  name: 'tests',
  rattle: 'rattle@1.0.0',
  dependencies: {
    rattlebell__base64: { path: '../packages/base64' },
    rattlebell__hex: { path: '../packages/hex' },
    rattlebell__json: '^0.1.0',
  },
  unsafeDependencies: { rattlebell__serialize: '^0.1.0', rattlebell__url: '^0.1.0' },
};
const hexManifest = {
  name: 'rattlebell__hex',
  dependencies: {
    rattlebell__args: '^0.1.0',
    rattlebell__base64: { path: '../base64', version: '^0.1.0' },
    rattlebell__serialize: '^0.1.0',
  },
  unsafeDependencies: { rattlebell__toml: '^0.2.0' },
};

const checkoutFiles = {
  ...buildInstalledBell(bell),
  'tests/rattlebell.json': JSON.stringify(testManifest),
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
  'scripts/lay-out-package.mjs': layOutPackage,
  'packages/hex/rattlebell.json': JSON.stringify(hexManifest),
  'packages/hex/src/main.rt': '// hex\n',
  'packages/hex/bins/dump/src/main.rt': `// dump ${'/'.repeat(20)}\n`,
  'packages/http/rattlebell.json': '{}',
  'packages/http/src/main.rt': `// http ${'/'.repeat(30)}\n`,
};

const checkVerifiedBuild = (scriptArguments, files) =>
  withTestScript(files, ['scripts/check-verified-build.sh', ...scriptArguments]);

// What the script prints for a program with this main.rt whose check gets these arguments. The lock of the test program
// holds more than a program of a package needs, so its install changes the copy.
const describeCheck = (program, programLines, checkArguments = '') => [
  `check-verified-build.sh: ${program}`,
  `bell install ${program.includes('/bins/') ? '--no-frozen-lockfile' : '--frozen-lockfile'}`,
  `bell check${checkArguments}`,
  ...programLines,
];

const describeProgram = (program, checkArguments) =>
  describeCheck(program, [checkoutFiles[`${program}/src/main.rt`].trimEnd()], checkArguments);

const describePackage = (name, checkArguments) =>
{
  const [programLine, ...checkLines] = describeProgram(`packages/${name}`, checkArguments);

  return [programLine, `lay out packages/${name} with node_modules/.bin/bell`, ...checkLines];
};

const describeTests = (names, checkArguments) =>
{
  const otherModules = testModules.filter((module) => !names.includes(module));
  const keptLines = mainLines.filter((line) =>
  {
    const [code] = line.split('//');

    return !otherModules.some((module) => code.includes(module));
  });

  return [
    `check-verified-build.sh: the tests of ${names.join(' ')}`,
    ...describeCheck('.verified-build', keptLines, checkArguments),
  ];
};

const readLines = (stdout) => stdout.trimEnd().split('\n');

describe('check-verified-build.sh', () =>
{
  const timeout = ' --timeout 1800';
  const describePrograms = (...programs) => programs.flatMap((program) => describeProgram(program, timeout));
  const describePackages = (...names) => names.flatMap((name) => describePackage(name, timeout));
  const dump = 'packages/hex/bins/dump';
  const checkedCases = [
    { asked: ['tests', '1/2'], due: describeTests(['big', 'tiny'], timeout) },
    { asked: ['tests', '2/2'], due: describeTests(['middle', 'small'], timeout) },
    { asked: ['tests', '1/1'], due: describeTests(['big', 'middle', 'small', 'tiny'], timeout) },
    { asked: ['tests', 'tiny', 'middle'], due: describeTests(['tiny', 'middle'], timeout) },
    { asked: ['programs', '1/2'], due: describePrograms('examples/first') },
    { asked: ['programs', '2/2'], due: describePrograms(dump, 'examples/second', 'examples/third') },
    { asked: ['programs', 'examples/third', dump], due: describePrograms('examples/third', dump) },
    { asked: ['packages', 'hex'], due: describePackages('hex') },
    { asked: ['packages', '1/1'], due: describePackages('http', 'hex') },
  ];

  for (const { asked, due } of checkedCases)
  {
    it(`checks what "${asked.join(' ')}" asks for, and nothing else`, async () =>
    {
      const { status, stdout } = await checkVerifiedBuild([...asked, '--timeout', '1800'], checkoutFiles);

      assert.equal(status, 0);
      assert.deepEqual(readLines(stdout), due);
    });
  }

  it('checks a program of a package with its own proofs, and with what the package depends on alone', async () =>
  {
    const { status, stdout } = await checkVerifiedBuild(['programs', dump], {
      ...checkoutFiles,
      [`${dump}/proofs/Lib.antt`]: 'its tactic\n',
      [`${dump}/src/check`]: 'cat proofs/Lib.antt rattlebell.json\n',
    });
    const [tactic, manifest] = readLines(stdout).slice(-2);

    assert.equal(status, 0);
    assert.equal(tactic, 'its tactic');
    assert.deepEqual(JSON.parse(manifest), {
      ...testManifest,
      dependencies: {
        rattlebell__args: '^0.1.0',
        rattlebell__base64: { path: '../packages/base64' },
        rattlebell__hex: { path: '../packages/hex' },
        rattlebell__toml: '^0.2.0',
      },
      unsafeDependencies: { rattlebell__serialize: '^0.1.0' },
    });
  });

  it('takes nothing from the share of a call before', async () =>
  {
    const { status, stdout } = await checkVerifiedBuild(['tests', 'tiny'], {
      ...checkoutFiles,
      '.verified-build/src/check': 'exit 2\n',
    });

    assert.equal(status, 0);
    assert.deepEqual(readLines(stdout), describeTests(['tiny']));
  });

  it('takes nothing from the folder of a package that a call before made', async () =>
  {
    const { status, stdout } = await checkVerifiedBuild(['packages', 'hex'], {
      ...checkoutFiles,
      '.verified-build/src/check': 'exit 2\n',
    });

    assert.equal(status, 0);
    assert.deepEqual(readLines(stdout), describePackage('hex'));
  });

  it('checks each program behind one that failed, and exits with the status of the first', async () =>
  {
    const { status, stdout } = await checkVerifiedBuild(['programs', '1/1'], {
      ...checkoutFiles,
      'examples/first/src/check': 'exit 2\n',
      [`${dump}/src/check`]: 'exit 3\n',
      'examples/second/src/install': 'exit 1\n',
    });

    assert.equal(status, 2);
    assert.deepEqual(readLines(stdout), [
      ...describeProgram('examples/first'),
      ...describeProgram(dump),
      ...describeProgram('examples/second').slice(0, 2),
      ...describeProgram('examples/third'),
    ]);
  });

  it('checks each package behind one it cannot lay out, and fails all the same', async () =>
  {
    const { status, stdout } = await checkVerifiedBuild(['packages', 'http', 'hex'], {
      ...checkoutFiles,
      'packages/http/unpackable': '',
    });

    assert.equal(status, 1);
    assert.deepEqual(readLines(stdout), [...describePackage('http').slice(0, 2), ...describePackage('hex')]);
  });

  it('starts no further check after Ctrl-C, which bell itself outlives', async () =>
  {
    const { status, stdout } = await checkVerifiedBuild(['programs', '1/1'], {
      ...checkoutFiles,
      'examples/first/src/check': "trap '' INT\nkill -INT 0\necho 'its verdict'\nexit 3\n",
    });

    assert.equal(status, 130);
    assert.deepEqual(readLines(stdout), [...describeProgram('examples/first'), 'its verdict']);
  });

  const onTrust = 'hex 0.1.0: accepted, perhaps on trust in contracts of functions of another language';
  const answerCases = [
    { answer: 'hex 0.1.0: accepted', bellStatus: 0, due: 0 },
    { answer: 'hex 0.1.0: refused, with 1 unproved goal:', bellStatus: 2, due: 2 },
    { answer: onTrust, bellStatus: 0, due: 3 },
    { answer: onTrust, bellStatus: 2, due: 2 },
  ];

  for (const { answer, bellStatus, due } of answerCases)
  {
    it(`exits with ${due} where bell says "${answer}" and exits with ${bellStatus}`, async () =>
    {
      const { status, stdout } = await checkVerifiedBuild(['programs', 'examples/second'], {
        ...checkoutFiles,
        'examples/second/src/check': `echo '${answer}'\necho 'the last line'\nexit ${bellStatus}\n`,
      });

      assert.equal(status, due);
      assert.deepEqual(readLines(stdout), [...describeProgram('examples/second'), answer, 'the last line']);
    });
  }

  it('checks on a machine without GNU time', async () =>
  {
    const { status, stdout, stderr } = await checkVerifiedBuild(['programs', 'examples/second'], {
      ...checkoutFiles,
      'examples/second/src/check': 'exit 2\n',
      'bin/time': '#!/bin/sh\nexit 1\n',
    });

    assert.deepEqual({ status, stderr }, { status: 2, stderr: '' });
    assert.deepEqual(readLines(stdout), describeProgram('examples/second'));
  });

  const refusedCases = [
    { asked: [], text: /usage: scripts\/check-verified-build\.sh tests\|programs\|packages/u },
    { asked: ['examples'], text: /usage: scripts\/check-verified-build\.sh tests\|programs\|packages/u },
    { asked: ['tests'], text: /tests: give a share, such as 1\/5, or some of big, middle, small, tiny/u },
    { asked: ['tests', '--timeout', '1800'], text: /tests: give a share/u },
    { asked: ['tests', 'support'], text: /tests: there is no support/u },
    { asked: ['tests', '5/5'], text: /tests: the share 5\/5 holds nothing/u },
    { asked: ['tests', '3/2'], text: /tests: the share 3\/2 holds nothing/u },
    { asked: ['programs', 'examples/second', 'second'], text: /programs: there is no second/u },
    { asked: ['programs', 'packages/hex'], text: /programs: there is no packages\/hex/u },
    { asked: ['packages', 'cookie'], text: /packages: there is no cookie/u },
    { asked: ['programs', '1/1', '--json'], text: /--json hides an answer on trust/u },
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
