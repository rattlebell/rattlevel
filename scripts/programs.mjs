// Starts programs as processes and judges how each ends, for check-processes.mjs and check-new-projects.mjs. No program
// of Rattle can do it, since none can start a process, send a signal, or open a terminal. It needs Linux, for /proc.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { dirname } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const CASE_DEADLINE_MS = 10_000;
const POLL_PAUSE_MS = 5;
const SIGTERM_NUMBER = 15;
// 128 and the number of the signal, as a shell tells it.
export const SIGNALLED_EXIT_CODE = 128 + SIGTERM_NUMBER;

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
