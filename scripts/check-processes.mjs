import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { drivePusher } from './drive-pusher.mjs';
import { reportFaults } from './root-check.mjs';

// How a process with an application starts and ends: the example hello, and the applications that the test program is
// with an argument. Beside them, two processes at once on the files of SQLite, and each test that waits for the client
// of SQLite, whose failure ends its process. No program of Rattle can hold it, since none can start a process, send a
// signal, or open a terminal. It needs Linux, for /proc, and the program script of util-linux, for the terminal.

const CASE_DEADLINE_MS = 10_000;
const POLL_PAUSE_MS = 5;
const SIGTERM_NUMBER = 15;
// 128 and the number of the signal, as a shell tells it.
const SIGNALLED_EXIT_CODE = 128 + SIGTERM_NUMBER;
// What RunError::Cut shows, so that a program which fails for another reason does not pass.
const cutPattern = /a second signal cut the stop short/u;
const failedStartPattern = /on_start hook 2 failed at the start: the disk is full/u;
const panicPattern = /^panicked at /mu;
// With this one a process ends that dies in the middle of its work, as DEATH in tests/src/database_tests.rt.
const DEATH_EXIT_CODE = 3;
// The parts of a task that run at once, with their exit codes.
const pairs = [
  [
    ['twin', 0],
    ['twin', 0],
  ],
  [
    ['dying', DEATH_EXIT_CODE],
    ['heir', 0],
  ],
];

const waitUntil = async (isReached, abortSignal) =>
{
  while (!(await isReached()))
  {
    await sleep(POLL_PAUSE_MS, undefined, { signal: abortSignal });
  }
};

// All are held until the last is known, so that no two programs get the same one.
const findFreePorts = async (count) =>
{
  const servers = Array.from({ length: count }, () => createServer().listen(0, '127.0.0.1'));

  await Promise.all(servers.map((server) => once(server, 'listening')));

  const ports = servers.map((server) => server.address().port);

  await Promise.all(servers.map((server) => once(server.close(), 'close')));

  return ports;
};

const startProgram = (path, programArguments, variables, options = {}) =>
{
  const program = {
    output: '',
    // Starts it once more, after it ended, and its output goes on.
    start: () =>
    {
      const child = spawn(path, programArguments, {
        ...options,
        cwd: dirname(path),
        env: variables,
      });

      program.child = child;
      program.ending = once(child, 'close');
      // The case awaits it later, or never where it fails before.
      program.ending.catch(() => {});
      // A program may end before it reads what is typed.
      child.stdin.on('error', () => {});

      for (const stream of [child.stdout, child.stderr])
      {
        stream.setEncoding('utf8').on('data', (text) =>
        {
          program.output += text;
        });
      }
    },
  };

  program.start();

  return program;
};

const isRunning = ({ child }) => child.exitCode === null && child.signalCode === null;

const expectRunning = (program) =>
{
  if (!isRunning(program))
  {
    throw new Error('it ended too early');
  }
};

const waitForOutput = (program, text, abortSignal) =>
  waitUntil(() =>
  {
    expectRunning(program);

    return program.output.includes(text);
  }, abortSignal);

const isSignalPending = ({ child }) =>
{
  const pendingMask = readFileSync(`/proc/${child.pid}/status`, 'utf8').match(/^ShdPnd:\s*([0-9a-f]+)$/mu)[1];

  return ((BigInt(`0x${pendingMask}`) >> BigInt(SIGTERM_NUMBER - 1)) & 1n) === 1n;
};

const sendSignal = async (program, abortSignal) =>
{
  program.child.kill('SIGTERM');
  await waitUntil(() => !isRunning(program) || !isSignalPending(program), abortSignal);
};

// Two signals that are pending at one time are one, so the second waits until the program took the first.
const sendTwoSignals = async (program, abortSignal) =>
{
  await sendSignal(program, abortSignal);
  program.child.kill('SIGTERM');
};

const typeLine = (line) => (program) =>
{
  program.child.stdin.write(`${line}\n`);
};

// Types the line behind each prompt, as soon as it stands there.
const answerEach = (prompt, line) => (program) =>
{
  let answeredCount = 0;
  const answerPrompts = () =>
  {
    const promptCount = program.output.split(prompt).length - 1;

    for (; answeredCount < promptCount; answeredCount += 1)
    {
      typeLine(line)(program);
    }
  };

  answerPrompts();
  program.child.stdout.on('data', answerPrompts);
};

const expectEnd = async (program, expectedCode, ...patterns) =>
{
  const [exitCode, signalName] = await program.ending;

  if (exitCode !== expectedCode)
  {
    throw new Error(`it ended with ${signalName ?? exitCode}, not with ${expectedCode}`);
  }

  for (const pattern of patterns)
  {
    if (!pattern.test(program.output))
    {
      throw new Error(`what it wrote does not match ${pattern}`);
    }
  }
};

// The judges of most cases: the program ends by itself, or after what is done to it once it wrote a text.
const endByItself =
  (exitCode, ...patterns) =>
  (program) =>
    expectEnd(program, exitCode, ...patterns);

const endAfter =
  (text, act, exitCode, ...patterns) =>
  async (program, _port, abortSignal) =>
  {
    await waitForOutput(program, text, abortSignal);
    await act(program, abortSignal);
    await expectEnd(program, exitCode, ...patterns);
  };

const openConnection = async (port, abortSignal) =>
{
  const socket = connect({ host: '127.0.0.1', port, signal: abortSignal });

  try
  {
    await once(socket, 'connect', { signal: abortSignal });
    // A program that is cut resets its connections, and the end of a case aborts them.
    socket.on('error', () => {});

    return socket;
  }
  catch (error)
  {
    socket.destroy();

    if (error.code === 'ECONNREFUSED')
    {
      return undefined;
    }

    throw error;
  }
};

const waitForConnection = async (program, port, abortSignal) =>
{
  let socket;

  await waitUntil(async () =>
  {
    expectRunning(program);
    socket = await openConnection(port, abortSignal);

    return socket !== undefined;
  }, abortSignal);

  return socket.setEncoding('utf8');
};

const readUntil = async (socket, text, abortSignal) =>
{
  let received = '';

  while (!received.includes(text))
  {
    const [chunk] = await once(socket, 'data', { signal: abortSignal });

    received += chunk;
  }

  return received;
};

const stopHello = async (program, port, abortSignal) =>
{
  const socket = await waitForConnection(program, port, abortSignal);

  socket.write('GET / HTTP/1.1\r\nhost: localhost\r\n\r\n');

  const answer = await readUntil(socket, '</html>', abortSignal);

  if (!answer.startsWith('HTTP/1.1 200 '))
  {
    throw new Error('it did not answer the page with a 200');
  }

  program.child.kill('SIGTERM');
  await expectEnd(program, 0);
};

const cutRequestOfHello = async (program, port, abortSignal) =>
{
  const socket = await waitForConnection(program, port, abortSignal);

  socket.write(
    'POST /guests HTTP/1.1\r\nhost: localhost\r\ncontent-type: application/x-www-form-urlencoded\r\n' +
      'content-length: 9\r\nexpect: 100-continue\r\n\r\n',
  );
  // The server asks for the body once the handler reads it.
  await readUntil(socket, '100 Continue', abortSignal);
  socket.write('name=');
  await sendTwoSignals(program, abortSignal);
  await expectEnd(program, SIGNALLED_EXIT_CODE, cutPattern);
};

const cutGreedyTask = async (program, _port, abortSignal) =>
{
  await waitForOutput(program, 'the task runs', abortSignal);
  program.child.kill('SIGTERM');
  // From here on only the task is left, which never gives its worker back.
  await waitForOutput(program, 'the application is gone', abortSignal);
  program.child.kill('SIGTERM');
  await expectEnd(program, 1, cutPattern);
};

// The open connections of the pages end with the program, within its deadline, and come back to the next one.
const visitWithPusher = async (program, port, abortSignal) =>
{
  const stopProgram = async () =>
  {
    program.child.kill('SIGTERM');
    await expectEnd(program, 0);
  };

  await waitForConnection(program, port, abortSignal);
  await drivePusher(
    port,
    async () =>
    {
      await stopProgram();
      program.start();
    },
    abortSignal,
  );
  await stopProgram();
};

// The parts of a task at once, each with the exit code that is due, as run_at_once of check-databases.sh runs them on a
// server. What they write stands behind that of the program.
const runAtOnce = async (program, [path, task, folder], parts, abortSignal) =>
{
  await Promise.all(
    parts.map(async ([part, dueExitCode]) =>
    {
      const beside = startProgram(path, [task, folder, part], {}, { signal: abortSignal, killSignal: 'SIGKILL' });

      for (const stream of [beside.child.stdout, beside.child.stderr])
      {
        stream.on('data', (text) =>
        {
          program.output += text;
        });
      }

      try
      {
        await expectEnd(beside, dueExitCode);
      }
      catch (error)
      {
        throw new Error(`the part ${part}: ${error.message}`, { cause: error });
      }
    }),
  );
};

// The program makes the databases of the folder for the processes.
const runPairs = (words) => async (program, _port, abortSignal) =>
{
  await expectEnd(program, 0);

  for (const parts of pairs)
  {
    await runAtOnce(program, words, parts, abortSignal);
  }
};

// The judge of what waits for the client: it fails by itself. Once it passes, its name goes from the list.
const failSoFar = (judge) => async (program, port, abortSignal) =>
{
  let hasPassed = false;

  try
  {
    await judge(program, port, abortSignal);
    hasPassed = true;
  }
  catch (error)
  {
    if (!panicPattern.test(program.output))
    {
      throw error;
    }
  }

  if (hasPassed)
  {
    throw new Error('it passes, so its name goes from the list in tests/src/rattlevel_sqlite/waiting.rt');
  }
};

// The program behind a pseudo terminal, which `script` of util-linux opens. It ends as the program does.
const onTerminal = (path, word) => ({
  path: '/usr/bin/script',
  programArguments: ['--quiet', '--return', '--flush', '--command', `'${path}' ${word}`, '/dev/null'],
});

// The program with a file as its standard output that may not grow past the limit. Its last line shows the file.
const fullOutputScript = `
file=$(mktemp) && exec 3>>"$file" 4<"$file" && rm "$file" || exit
trap '' XFSZ
ulimit -S -f 4
"$0" full-output >&3 && cat <&4`;

const buildCases = (hello, tests) => [
  { name: 'hello ends at a signal', path: hello, judge: stopHello },
  { name: 'hello with a request under way', path: hello, judge: cutRequestOfHello },
  {
    name: 'a word that is no UTF-8',
    path: '/bin/sh',
    programArguments: ['-c', String.raw`exec "$0" "$(printf '\377')"`, hello],
    judge: endByItself(2, /^a word is no UTF-8\n$/u),
  },
  {
    name: 'a blocked factory',
    path: tests,
    programArguments: ['blocked-factory'],
    judge: endAfter('the factory blocks', sendTwoSignals, 1, cutPattern),
  },
  { name: 'a greedy task', path: tests, programArguments: ['greedy-task'], judge: cutGreedyTask },
  {
    // Nobody sends it a signal, so it ends although its task never gives its worker back.
    name: 'a failed start',
    path: tests,
    programArguments: ['failed-start'],
    judge: endByItself(1, failedStartPattern, /the task runs/u),
  },
  {
    // The start has failed before the signals come, so the program tells that fault and not the cut.
    name: 'a failed start that is cut',
    path: tests,
    programArguments: ['failed-start-cut'],
    judge: endAfter('the application is gone', sendTwoSignals, 1, failedStartPattern),
  },
  {
    // The port is bound after the start, and the hooks of the stop run all the same.
    name: 'a taken port',
    path: tests,
    programArguments: ['taken-port'],
    judge: endByItself(1, /^the start\nthe stop\n/u, /the server cannot listen on 127\.0\.0\.1:/u),
  },
  {
    // The first line breaks off, and the one behind it ends it before it begins.
    name: 'a log whose output is full for a while',
    path: '/bin/sh',
    programArguments: ['-c', fullOutputScript, tests],
    judge: endByItself(0, /^a*\n\S+ INFO {2}app: behind it\n$/u),
  },
  {
    // One migration ran before, whose row cannot be told, and the fault of the output does not hide the other one.
    name: 'a migration that fails while the output is full',
    path: '/bin/sh',
    programArguments: ['-c', '"$0" migrate >/dev/full', tests],
    judge: endByItself(1, /^error: the migration "teams" failed: the server refused it, /u),
  },
  {
    name: 'a command at a signal',
    path: tests,
    programArguments: ['wait'],
    judge: endAfter('the command runs', sendSignal, SIGNALLED_EXIT_CODE),
  },
  {
    // The factory goes on at the line, behind the signal, so the command does nothing.
    name: 'a command whose services come late',
    path: tests,
    programArguments: ['late'],
    judge: endAfter(
      'the factory waits',
      async (program, abortSignal) =>
      {
        await sendSignal(program, abortSignal);
        typeLine('')(program);
      },
      SIGNALLED_EXIT_CODE,
      /^the factory waits\n$/u,
    ),
  },
  {
    // It takes `Stopping`, so it ends itself, with an exit code of its own.
    name: 'a command that is told to stop',
    path: tests,
    programArguments: ['work'],
    judge: endAfter('the command runs', sendSignal, 3, /the command ends/u),
  },
  {
    name: 'a command that is cut',
    path: tests,
    programArguments: ['deaf'],
    judge: endAfter('the command runs', sendTwoSignals, SIGNALLED_EXIT_CODE, cutPattern),
  },
  {
    // The job ends within the time that the worker gives it at the stop.
    name: 'a worker that is told to stop',
    path: tests,
    programArguments: ['queue:work'],
    judge: endAfter(
      'the job runs',
      sendSignal,
      0,
      /the job hears of the stop\n/u,
      /queue: the job is done \{job=end /u,
      /^1 done, 0 to come again, 0 failed$/mu,
    ),
  },
  {
    // No terminal is there, so the safe answer stands and the command waits for nobody.
    name: 'a question to nobody',
    path: tests,
    programArguments: ['ask'],
    judge: endByItself(0, /Go on\? \[yes\] \(nobody is asked\)/u, /true\n/u),
  },
  {
    name: 'a question on a terminal',
    ...onTerminal(tests, 'ask'),
    judge: endAfter('Go on? [yes] ', typeLine('no'), 0, /false\r\n$/u),
  },
  {
    // Each line belongs to the question that waits for it, not to the one before that was given up.
    name: 'a question behind one that was given up',
    ...onTerminal(tests, 'ask-again'),
    judge: endAfter(
      'Which color? [red] ',
      answerEach('Which color? [red] ', 'blue'),
      0,
      /200 days are unanswered, 200 colors are blue\r\n$/u,
    ),
  },
  {
    name: 'words that do not fit',
    path: tests,
    programArguments: ['ask', '--loud'],
    judge: endByItself(2, /^--loud: no such option\n/u),
  },
  {
    // It has the services of the package, and no route has a name for its links.
    name: 'a command that runs alone',
    path: tests,
    programArguments: ['lone'],
    judge: endByItself(4, /^the lone command runs, true\n/mu, /INFO {2}app: a line of the log\n/u),
  },
  {
    name: 'a command that runs alone at a signal',
    path: tests,
    programArguments: ['lone-wait'],
    judge: endAfter('the command runs', sendSignal, SIGNALLED_EXIT_CODE, /^the command runs\n$/u),
  },
  {
    name: 'words that do not fit a command that runs alone',
    path: tests,
    programArguments: ['lone', '--loud'],
    judge: endByItself(2, /^--loud: no such option\n/u),
  },
  {
    // Every fault of the list comes at once, and the command that was called does not run.
    name: 'a faulty list of commands that run alone',
    path: tests,
    programArguments: ['lone-faulty'],
    judge: endByItself(
      1,
      /^error: the application has faults:\n- the command lacking needs the service \S*Database, which nobody registered\n(?:- the command \w+ is registered twice\n){2}$/u,
    ),
  },
  {
    // The word is one of the package, so the same list is not checked.
    name: 'a word that no command that runs alone has',
    path: tests,
    programArguments: ['help'],
    judge: endByItself(0, /^no command ran alone\n$/u),
  },
  { name: 'the clients of the broadcasts', path: tests, programArguments: ['broadcast'], judge: visitWithPusher },
];

// What waits for the client of SQLite, as the test program tells it: the tasks, and the names of the tests.
const readWaiting = (tests) =>
{
  const lines = execFileSync(tests, ['sqlite-waiting'], { encoding: 'utf8' }).split('\n');
  const readKind = (kind) => lines.filter((line) => line.startsWith(kind)).map((line) => line.slice(kind.length));

  return { tasks: readKind('task '), names: readKind('test ') };
};

const buildSqliteCases = (tests, folder, waiting) =>
{
  const ofTasks = ['sqlite-migrator', 'sqlite-worker'].map((task) =>
  {
    const databases = join(folder, task);
    const judge = runPairs([tests, task, databases]);

    mkdirSync(databases);

    return {
      name: `two processes at once with ${task}`,
      path: tests,
      programArguments: [task, databases, 'prepare'],
      judge: waiting.tasks.includes(task) ? failSoFar(judge) : judge,
    };
  });
  const ofTests = waiting.names.map((name) => ({
    name: `the waiting test ${name}`,
    path: tests,
    programArguments: ['sqlite-waiting', name],
    judge: failSoFar(endByItself(0)),
  }));

  return [...ofTasks, ...ofTests];
};

const runCase = async ({ name, path, programArguments = [], judge }, port, folder) =>
{
  // The folder of a test stays behind where its process ends by a failure.
  const program = startProgram(path, programArguments, { APP_PORT: String(port), TMPDIR: folder });
  const abortController = new AbortController();
  const deadline = sleep(CASE_DEADLINE_MS, undefined, { signal: abortController.signal }).then(() =>
  {
    throw new Error(`it did not end within ${CASE_DEADLINE_MS} ms`);
  });

  // The abort below ends it where the case ended first.
  deadline.catch(() => {});

  const judging = judge(program, port, abortController.signal);

  judging.catch(() => {});

  try
  {
    await Promise.race([judging, deadline]);

    return undefined;
  }
  catch (error)
  {
    return `${name}: ${error.message}\n${program.output}`;
  }
  finally
  {
    abortController.abort();

    if (isRunning(program))
    {
      program.child.kill('SIGKILL');
    }
  }
};

const checkProcesses = async () =>
{
  if (process.argv.length !== 4)
  {
    console.error('check-processes.mjs: usage: node scripts/check-processes.mjs <hello> <rattlevel_tests>');
    process.exitCode = 1;

    return;
  }

  // Absolute, since each program runs in its own folder.
  const [hello, tests] = process.argv.slice(2).map((path) => resolve(path));
  const waiting = readWaiting(tests);
  const waitingCount = waiting.tasks.length + waiting.names.length;
  const folder = mkdtempSync(join(tmpdir(), 'rattlevel_processes_'));

  try
  {
    const cases = [...buildCases(hello, tests), ...buildSqliteCases(tests, folder, waiting)];
    const ports = await findFreePorts(cases.length);
    const outcomes = await Promise.all(cases.map((processCase, index) => runCase(processCase, ports[index], folder)));
    const faults = outcomes.filter((outcome) => outcome !== undefined);

    reportFaults(faults.map((fault) => `check-processes.mjs: ${fault}`));

    if (faults.length === 0)
    {
      console.log(`check-processes.mjs: ${cases.length - waitingCount} cases passed`);
    }

    if (waitingCount > 0)
    {
      const names = [...waiting.tasks, ...waiting.names].join(', ');

      console.log(`check-processes.mjs: ${waitingCount} wait for the client of SQLite: ${names}`);
    }
  }
  finally
  {
    rmSync(folder, { recursive: true, force: true });
  }
};

await checkProcesses();
