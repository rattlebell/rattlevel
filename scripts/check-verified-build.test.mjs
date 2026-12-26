import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { withTestScript } from './release/test-repository.mjs';

// A docker of a machine with 20,000 MB of memory that knows the image checker alone and runs the script of a container
// on the machine, with a home of its own and with the checkout, and the bell in it, at the place it comes from. The
// folder cgroup of the checkout stands for the one in which the kernel shows the container what it holds. It takes the
// folder of the cache only by an absolute path, since a relative one names a volume of the real docker, and keeps it
// below the folder of COMMAND_LOG. INTERRUPTED_PROGRAM names a program at which Ctrl-C reaches the script that asked
// for the container.
const docker = `#!/usr/bin/env bash
set -eu
if [ "$*" = 'info --format {{.MemTotal}}' ]; then
  echo 20971520000
  exit
fi
[ "$1" = run ]
shift
while [[ $1 == --* ]]; do
  case $1 in
    --rm | --init) shift; continue ;;
    --memory | --memory-swap) echo "$1 $2" >>"$COMMAND_LOG" ;;
    --env) export "$2" ;;
    --entrypoint) entrypoint=$2 ;;
    --volume)
      case $2 in
        *:/checkout:ro) checkout=\${2%%:*} ;;
        /*:/bazel-disk-cache) cache=$(dirname "$COMMAND_LOG")\${2%%:*}; mkdir -p "$cache" ;;
      esac
      ;;
  esac
  shift 2
done
[ "$1" = checker ]
shift
if [ "$entrypoint" != sh ]; then
  echo "$entrypoint $*" >>"$COMMAND_LOG"
  exit
fi
if [ "\${INTERRUPTED_PROGRAM:-}" = "$PROGRAM" ]; then
  kill -INT "$PPID"
  exit 130
fi
BELL=\${BELL/#\\/checkout/$checkout}
script=\${2//\\/checkout/$checkout}
script=\${script//\\/sys\\/fs\\/cgroup/$checkout/cgroup}
script=\${script//\\/bazel-disk-cache/\${cache:-/no-cache}}
shift 2
HOME=$(mktemp -d "$(dirname "$COMMAND_LOG")/container.XXXXXX")
cd "$HOME"
sh -euc "$script" "$@"
`;

// A bell whose install fails in a program without a lock, and whose check logs its arguments, the modules of the
// program, and the settings of Bazel, holds the memory that a comment of the program names for two seconds, and ends
// with the status that such a comment names.
const bell = `#!/usr/bin/env bash
set -eu
case $1 in
  install) [ -e rattlebell.lock ] ;;
  check)
    program=$(cat src/main.rt)
    modules=$(printf '%s\\n' "$program" | sed -n 's/^mod \\(.*\\);.*/\\1/p')
    echo "$*:" \${modules:-no module} >>"$COMMAND_LOG"
    sed 's/^/setting /' "$HOME/.bazelrc" >>"$COMMAND_LOG"
    held=$(printf '%s\\n' "$program" | sed -n 's/.*holds \\([0-9]*\\) bytes.*/\\1/p')
    if [ -n "$held" ]; then
      memory=$(dirname "$COMMAND_LOG")/cgroup/memory.stat
      cp "$memory" "$memory.before"
      echo "anon $held" >"$memory"
      sleep 2
      mv "$memory.before" "$memory"
    fi
    exit "$(printf '%s\\n' "$program" | sed -n 's/.*exits with //p' | grep . || echo 0)"
    ;;
esac
`;

// The bell a checkout pins, as pnpm installs it, whose code names the image of a check.
const installedBell = {
  'package.json': '{ "devDependencies": { "rattlebell": "0.8.0" } }',
  'node_modules/.bin/bell': bell,
  'node_modules/rattlebell/package.json': '{ "version": "0.8.0" }',
  'node_modules/rattlebell/dist/bell.mjs': '  BAZEL_CONTAINER_IMAGE = "checker";\n',
};

// Two packages, the name of one of which starts with that of the other and has two modules of tests, and two examples.
const checkoutFiles = {
  ...installedBell,
  'packages/hex/rattlebell.json': '{}',
  'packages/hex_text/rattlebell.json': '{}',
  'tests/rattlebell.lock': '{}',
  'tests/src/main.rt': 'mod hex;\nmod hex_text;\nmod parts_of_hex_text;\nmod support;\n',
  'examples/first/rattlebell.lock': '{}',
  'examples/first/src/main.rt': 'mod first;\n',
  'examples/second/rattlebell.lock': '{}',
  'examples/second/src/main.rt': 'mod second;\n',
};

const memorySetting = 'setting build --local_resources=memory=HOST_RAM*.5';

// Runs the script in a repository with these files, and returns what it answers, with each check of bell and each
// change of an owner that it asked for, the settings of Bazel at each check, and the limits of each container.
const checkVerifiedBuild = (scriptArguments, files, environment = {}) =>
  withTestScript(
    { 'bin/docker': docker, ...files },
    ['scripts/check-verified-build.sh', ...scriptArguments],
    environment,
    async ({ waitForExit, readCommands }) => ({
      ...(await waitForExit()),
      commands: readCommands('check', 'check:', 'chown'),
      settings: readCommands('setting'),
      limits: readCommands('--memory', '--memory-swap'),
    }),
  );

describe('check-verified-build.sh', () =>
{
  const jobsCases = [
    { packageCount: 1, exampleCount: 0, jobCount: 1 },
    { packageCount: 5, exampleCount: 1, jobCount: 6 },
    { packageCount: 7, exampleCount: 1, jobCount: 8 },
    { packageCount: 7, exampleCount: 2, jobCount: 8 },
    { packageCount: 14, exampleCount: 1, jobCount: 8 },
  ];

  for (const { packageCount, exampleCount, jobCount } of jobsCases)
  {
    // Without a bell, since CI asks for the jobs before it installs one.
    it(`deals ${packageCount} packages and ${exampleCount} examples out to ${jobCount} of 8 jobs`, async () =>
    {
      const parts = [
        ...Array.from({ length: packageCount }, (_, i) => `packages/hex_${i}`),
        ...Array.from({ length: exampleCount }, (_, i) => `examples/hex_${i}`),
      ];
      const files = Object.fromEntries(parts.map((part) => [`${part}/rattlebell.json`, '{}']));

      const { status, stdout, stderr } = await checkVerifiedBuild(['jobs', '8'], files);
      const jobs = stdout.trimEnd().split('\n').map((line) => line.split(' '));
      const sizes = jobs.map((job) => job.length);

      assert.deepEqual({ status, stderr }, { status: 0, stderr: '' });
      assert.equal(jobs.length, jobCount);
      assert.match(jobs[0][0], /^packages\//u);
      assert.deepEqual(jobs.flat().sort(), parts.sort());
      assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, stdout);
    });
  }

  it('checks the packages alone before each module of tests and before each example, without a cache', async () =>
  {
    const { status, stderr, commands } = await checkVerifiedBuild([], checkoutFiles);

    assert.deepEqual({ status, stderr }, { status: 0, stderr: '' });
    assert.deepEqual(commands, [
      'check: support',
      'check: hex support',
      'check: hex_text support',
      'check: parts_of_hex_text support',
      'check: no module',
      'check: first',
      'check: no module',
      'check: second',
    ]);
  });

  it('keeps a line that names several modules of tests for each of them alone', async () =>
  {
    const { status, stderr, commands } = await checkVerifiedBuild(['packages/hex', 'packages/hex_text'], {
      ...checkoutFiles,
      'tests/src/main.rt': checkoutFiles['tests/src/main.rt'].concat('mod table; // for hex and parts_of_hex_text\n'),
    });

    assert.deepEqual({ status, stderr }, { status: 0, stderr: '' });
    assert.deepEqual(commands, [
      'check: support',
      'check: hex support table',
      'check: hex_text support',
      'check: parts_of_hex_text support table',
    ]);
  });

  it('checks only the parts it is given, and hands each other argument to bell', async () =>
  {
    const { status, stderr, commands } = await checkVerifiedBuild(
      ['packages/hex_text/', 'examples/first', '--timeout', '1800'],
      checkoutFiles,
    );

    assert.deepEqual({ status, stderr }, { status: 0, stderr: '' });
    assert.deepEqual(commands, [
      'check --timeout 1800: support',
      'check --timeout 1800: hex_text support',
      'check --timeout 1800: parts_of_hex_text support',
      'check --timeout 1800: no module',
      'check --timeout 1800: first',
    ]);
  });

  const cacheCases = [
    { name: 'an absolute path', cacheFolder: '/cache' },
    { name: 'a path relative to the folder of the caller', cacheFolder: 'cache' },
  ];

  for (const { name, cacheFolder } of cacheCases)
  {
    it(`gives the folder of the cache to the user of the image, and names it to Bazel, for ${name}`, async () =>
    {
      const { status, stderr, commands, settings } = await checkVerifiedBuild(['packages/hex'], checkoutFiles, {
        BAZEL_DISK_CACHE: cacheFolder,
      });

      assert.deepEqual({ status, stderr }, { status: 0, stderr: '' });
      assert.deepEqual(commands, ['chown -R checker /bazel-disk-cache', 'check: support', 'check: hex support']);
      assert.equal(settings.length, 4);
      assert.equal(settings[0], memorySetting);
      assert.match(settings[1], /^setting common --disk_cache=\/.*\/cache$/u);
      assert.deepEqual(settings.slice(2), settings.slice(0, 2));
    });
  }

  it('gives each container four fifths of the memory and no swap, and Bazel half of that', async () =>
  {
    const { status, stderr, settings, limits } = await checkVerifiedBuild(
      ['packages/hex', 'examples/first'],
      checkoutFiles,
    );
    const containerLimits = ['--memory 16777216000', '--memory-swap 16777216000'];

    assert.deepEqual({ status, stderr }, { status: 0, stderr: '' });
    assert.deepEqual(limits, [...containerLimits, ...containerLimits]);
    assert.deepEqual(settings, Array(4).fill(memorySetting));
  });

  const cgroupCases = [
    { version: 1, path: 'cgroup/memory/memory.stat', text: 'rss 1048576\ntotal_cache 9\ntotal_rss 1048576000\n' },
    { version: 2, path: 'cgroup/memory.stat', text: 'anon 1048576000\nfile 9\nanon_thp 9\n' },
  ];

  for (const { version, path, text } of cgroupCases)
  {
    it(`names the memory each check held and the limit, by version ${version} of the cgroups`, async () =>
    {
      const { status, stdout, stderr } = await checkVerifiedBuild(['packages/hex'], {
        ...checkoutFiles,
        [path]: text,
      });

      assert.deepEqual({ status, stderr }, { status: 0, stderr: '' });
      assert.deepEqual(stdout.split('\n').filter((line) => line.includes('held')), [
        'packages: held up to 1000 of 16000 MB of memory',
        'hex: held up to 1000 of 16000 MB of memory',
      ]);
    });
  }

  it('names the most memory a check held at any time, also for one that fails', async () =>
  {
    const { status, stdout, stderr } = await checkVerifiedBuild(['packages/hex'], {
      ...checkoutFiles,
      'cgroup/memory.stat': 'anon 1048576000\n',
      'tests/src/main.rt': 'mod hex; // holds 3145728000 bytes and exits with 3\n',
    });

    assert.deepEqual({ status, stderr }, { status: 3, stderr: 'hex: the verified build failed\n' });
    assert.match(stdout, /^hex: held up to 3000 of 16000 MB of memory$/mu);
  });

  it('goes on after each check that fails, names it, and exits with the status of the first', async () =>
  {
    const { status, stderr, commands } = await checkVerifiedBuild([], {
      ...checkoutFiles,
      'tests/src/main.rt': 'mod hex; // exits with 2\nmod hex_text;\nmod support;\n',
      'examples/first/src/main.rt': 'mod first; // exits with 3\n',
    });

    assert.equal(status, 2);
    assert.equal(stderr, 'hex: the verified build failed\nexamples/first: the verified build failed\n');
    assert.equal(commands.length, 7);
  });

  it('fails after an install that fails, and goes on with the next program', async () =>
  {
    const { 'tests/rattlebell.lock': _, ...files } = checkoutFiles;
    const { status, commands } = await checkVerifiedBuild([], files);

    assert.equal(status, 1);
    assert.deepEqual(commands, ['check: no module', 'check: first', 'check: no module', 'check: second']);
  });

  it('starts no other program after Ctrl-C', async () =>
  {
    const { status, commands } = await checkVerifiedBuild([], checkoutFiles, {
      INTERRUPTED_PROGRAM: 'examples/first',
    });

    assert.equal(status, 130);
    assert.deepEqual(commands, [
      'check: support',
      'check: hex support',
      'check: hex_text support',
      'check: parts_of_hex_text support',
    ]);
  });

  const jobsUsage = /usage: scripts\/check-verified-build\.sh jobs <limit>$/mu;

  const { 'node_modules/.bin/bell': _, ...filesWithoutBell } = checkoutFiles;

  const refusedCases = [
    {
      name: 'a checkout without a bell',
      scriptArguments: [],
      files: filesWithoutBell,
      text: /no bell at node_modules\/\.bin\/bell: run pnpm install --frozen-lockfile$/mu,
    },
    {
      name: 'a bell of another version than package.json pins',
      scriptArguments: [],
      files: { ...checkoutFiles, 'node_modules/rattlebell/package.json': '{ "version": "0.3.0" }' },
      text: /bell 0\.3\.0 is installed, but package\.json pins 0\.8\.0: run pnpm install --frozen-lockfile$/mu,
    },
    {
      name: 'a bell that names no image',
      scriptArguments: [],
      files: { ...checkoutFiles, 'node_modules/rattlebell/dist/bell.mjs': '' },
      text: /the installed bell names no BAZEL_CONTAINER_IMAGE$/mu,
    },
    {
      name: 'a part that the checkout does not hold',
      scriptArguments: ['packages/hex', 'packages/he'],
      files: checkoutFiles,
      text: /packages\/he is no package and no example of the checkout$/mu,
    },
    {
      name: 'an empty checkout',
      scriptArguments: [],
      files: {},
      text: /the checkout holds no package and no example$/mu,
    },
    {
      name: 'to list the jobs of an empty checkout',
      scriptArguments: ['jobs', '8'],
      files: {},
      text: /the checkout holds no package and no example$/mu,
    },
    {
      name: 'to deal the parts out to 0 jobs',
      scriptArguments: ['jobs', '0'],
      files: checkoutFiles,
      text: jobsUsage,
    },
    {
      name: 'a limit of jobs that is no number',
      scriptArguments: ['jobs', 'eight'],
      files: checkoutFiles,
      text: jobsUsage,
    },
    {
      name: 'to list the jobs without a limit',
      scriptArguments: ['jobs'],
      files: checkoutFiles,
      text: jobsUsage,
    },
  ];

  for (const { name, scriptArguments, files, text } of refusedCases)
  {
    it(`refuses ${name}`, async () =>
    {
      const { status, stdout, stderr, commands } = await checkVerifiedBuild(scriptArguments, files);

      assert.match(stderr, text);
      assert.deepEqual({ status, stdout, commands }, { status: 1, stdout: '', commands: [] });
    });
  }
});
