import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

// How a process with an application starts and ends: the example hello, and the applications that the test program is
// with an argument. No program of Rattle can hold it, since none can start a process or send a signal. It needs Linux,
// for /proc.

const CASE_DEADLINE_MS = 10_000;
const POLL_PAUSE_MS = 5;
const SIGTERM_NUMBER = 15;
// What RunError::Cut shows, so that a program which fails for another reason does not pass.
const CUT_MESSAGE = 'a second signal cut the stop short';
// 128 and the number of the signal, as a shell tells it.
const DROPPED_EXIT_CODE = 128 + SIGTERM_NUMBER;
const COMMAND_RUNS_MESSAGE = 'the command runs';
const FAILED_START_MESSAGE = 'on_start hook 2 failed at the start: the disk is full';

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

const startProgram = (path, programArguments, variables) =>
{
  const child = spawn(path, programArguments, {
    cwd: dirname(path),
    env: variables,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const program = { child, output: '', ending: once(child, 'close') };

  // The case awaits it later, or never where it fails before.
  program.ending.catch(() => {});

  for (const stream of [child.stdout, child.stderr])
  {
    stream.setEncoding('utf8').on('data', (text) =>
    {
      program.output += text;
    });
  }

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

// Two signals that are pending at one time are one, so the second waits until the program took the first.
const sendTwoSignals = async (program, abortSignal) =>
{
  program.child.kill('SIGTERM');
  await waitUntil(() => !isSignalPending(program), abortSignal);
  program.child.kill('SIGTERM');
};

const expectExitCode = async (program, expected) =>
{
  const [exitCode, signalName] = await program.ending;

  if (exitCode !== expected)
  {
    throw new Error(`it ended with ${signalName ?? exitCode}, not with ${expected}`);
  }
};

const expectFailure = async (program, message) =>
{
  await expectExitCode(program, 1);

  if (!program.output.includes(message))
  {
    throw new Error(`it did not say "${message}"`);
  }
};

const expectCut = (program) => expectFailure(program, CUT_MESSAGE);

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
  await expectExitCode(program, 0);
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
  await expectCut(program);
};

const cutBlockedFactory = async (program, _port, abortSignal) =>
{
  await waitForOutput(program, 'the factory blocks', abortSignal);
  await sendTwoSignals(program, abortSignal);
  await expectCut(program);
};

const cutGreedyTask = async (program, _port, abortSignal) =>
{
  await waitForOutput(program, 'the task runs', abortSignal);
  program.child.kill('SIGTERM');
  // From here on only the task is left, which never gives its worker back.
  await waitForOutput(program, 'the application is gone', abortSignal);
  program.child.kill('SIGTERM');
  await expectCut(program);
};

// Nobody sends a signal to a program whose start failed, so it ends although its task never gives its worker back.
const endFailedStart = async (program) =>
{
  await expectFailure(program, FAILED_START_MESSAGE);

  if (!program.output.includes('the task runs'))
  {
    throw new Error('it did not run its task');
  }
};

// The start has failed before the signals come, so the program tells that fault and not the cut.
const cutFailedStart = async (program, _port, abortSignal) =>
{
  await waitForOutput(program, 'the application is gone', abortSignal);
  await sendTwoSignals(program, abortSignal);
  await expectFailure(program, FAILED_START_MESSAGE);
};

// The port is bound after the start, and the hooks of the stop run all the same.
const refuseTakenPort = async (program) =>
{
  await expectFailure(program, 'the server cannot listen on 127.0.0.1:');

  if (!program.output.startsWith('the start\nthe stop\n'))
  {
    throw new Error('it did not run its hooks');
  }
};

const dropCommand = async (program, _port, abortSignal) =>
{
  await waitForOutput(program, COMMAND_RUNS_MESSAGE, abortSignal);
  program.child.kill('SIGTERM');
  await expectExitCode(program, DROPPED_EXIT_CODE);
};

// The command takes `Stopping`, so it ends itself, with an exit code of its own.
const stopCommand = async (program, _port, abortSignal) =>
{
  await waitForOutput(program, COMMAND_RUNS_MESSAGE, abortSignal);
  program.child.kill('SIGTERM');
  await expectExitCode(program, 3);

  if (!program.output.includes('the command ends'))
  {
    throw new Error('it did not end by itself');
  }
};

const cutCommand = async (program, _port, abortSignal) =>
{
  await waitForOutput(program, COMMAND_RUNS_MESSAGE, abortSignal);
  await sendTwoSignals(program, abortSignal);
  await expectCut(program);
};

// No terminal is there, so the safe answer stands and the command waits for nobody.
const answerNothing = async (program) =>
{
  await expectExitCode(program, 0);

  if (!program.output.includes('Go on? [yes] (nobody is asked)') || !program.output.includes('true\n'))
  {
    throw new Error('it did not take the safe answer');
  }
};

const refuseWords = async (program) =>
{
  await expectExitCode(program, 2);

  if (!program.output.startsWith('--loud: no such option\n'))
  {
    throw new Error('it did not name the option');
  }
};

const runCase = async ({ name, path, programArguments, judge }, port) =>
{
  const program = startProgram(path, programArguments, { APP_PORT: String(port) });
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
  const cases = [
    { name: 'hello ends at a signal', path: hello, programArguments: [], judge: stopHello },
    { name: 'hello with a request under way', path: hello, programArguments: [], judge: cutRequestOfHello },
    { name: 'a blocked factory', path: tests, programArguments: ['blocked-factory'], judge: cutBlockedFactory },
    { name: 'a greedy task', path: tests, programArguments: ['greedy-task'], judge: cutGreedyTask },
    { name: 'a failed start', path: tests, programArguments: ['failed-start'], judge: endFailedStart },
    { name: 'a failed start that is cut', path: tests, programArguments: ['failed-start-cut'], judge: cutFailedStart },
    { name: 'a taken port', path: tests, programArguments: ['taken-port'], judge: refuseTakenPort },
    { name: 'a command at a signal', path: tests, programArguments: ['wait'], judge: dropCommand },
    { name: 'a command that is told to stop', path: tests, programArguments: ['work'], judge: stopCommand },
    { name: 'a command that is cut', path: tests, programArguments: ['deaf'], judge: cutCommand },
    { name: 'a question to nobody', path: tests, programArguments: ['ask'], judge: answerNothing },
    { name: 'words that do not fit', path: tests, programArguments: ['ask', '--loud'], judge: refuseWords },
  ];
  const ports = await findFreePorts(cases.length);
  const outcomes = await Promise.all(cases.map((processCase, index) => runCase(processCase, ports[index])));
  const faults = outcomes.filter((outcome) => outcome !== undefined);

  for (const fault of faults)
  {
    console.error(`check-processes.mjs: ${fault}`);
  }

  if (faults.length > 0)
  {
    process.exitCode = 1;

    return;
  }

  console.log(`check-processes.mjs: ${cases.length} cases passed`);
};

await checkProcesses();
