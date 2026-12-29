// Starts programs as processes and judges how each ends, for check-processes.mjs and check-new-projects.mjs. No program
// of Rattle can do it, since none can start a process, send a signal, or open a terminal. It needs Linux, for /proc.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { reportFaults } from './root-check.mjs';

const CASE_DEADLINE_MS = 10_000;
const POLL_PAUSE_MS = 5;
const SIGTERM_NUMBER = 15;
// 128 and the number of the signal, as a shell tells it.
export const SIGNALLED_EXIT_CODE = 128 + SIGTERM_NUMBER;

export const waitUntil = async (isReached, abortSignal) =>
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

export const startProgram = (path, programArguments, variables, options = {}) =>
{
  const program = {
    output: '',
    // Starts it once more, after it ended, and its output goes on.
    start: () =>
    {
      const child = spawn(path, programArguments, { cwd: dirname(path), ...options, env: variables });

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

export const waitForOutput = (program, text, abortSignal) =>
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

export const sendSignal = async (program, abortSignal) =>
{
  program.child.kill('SIGTERM');
  await waitUntil(() => !isRunning(program) || !isSignalPending(program), abortSignal);
};

// Two signals that are pending at one time are one, so the second waits until the program took the first.
export const sendTwoSignals = async (program, abortSignal) =>
{
  await sendSignal(program, abortSignal);
  program.child.kill('SIGTERM');
};

export const typeLine = (line) => (program) =>
{
  program.child.stdin.write(`${line}\n`);
};

// Types the line behind each prompt, as soon as it stands there.
export const answerEach = (prompt, line) => (program) =>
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

export const expectEnd = async (program, expectedCode, ...patterns) =>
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

export const waitForConnection = async (program, port, abortSignal) =>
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

export const readUntil = async (socket, text, abortSignal) =>
{
  let received = '';

  while (!received.includes(text))
  {
    const [chunk] = await once(socket, 'data', { signal: abortSignal });

    received += chunk;
  }

  return received;
};

// The judges of most cases: the program ends by itself, after what is done to it once it wrote a text, or at a signal
// once it answered its first page.
export const endByItself =
  (exitCode, ...patterns) =>
  (program) =>
    expectEnd(program, exitCode, ...patterns);

export const endAfter =
  (text, act, exitCode, ...patterns) =>
  async (program, _port, abortSignal) =>
  {
    await waitForOutput(program, text, abortSignal);
    await act(program, abortSignal);
    await expectEnd(program, exitCode, ...patterns);
  };

export const endAfterPage =
  (pattern) =>
  async (program, port, abortSignal) =>
  {
    const socket = await waitForConnection(program, port, abortSignal);

    socket.write('GET / HTTP/1.1\r\nhost: localhost\r\n\r\n');

    const answer = await readUntil(socket, '</html>', abortSignal);

    if (!answer.startsWith('HTTP/1.1 200 ') || !pattern.test(answer))
    {
      throw new Error(`it did not answer with a 200 and a page that matches ${pattern}:\n${answer}`);
    }

    program.child.kill('SIGTERM');
    await expectEnd(program, 0);
  };

// Ends every process of the group that the program leads, where one is left.
const killGroup = ({ child }) =>
{
  try
  {
    process.kill(-child.pid, 'SIGKILL');
  }
  catch (error)
  {
    if (error.code !== 'ESRCH')
    {
      throw error;
    }
  }
};

const runCase = async (programCase, port, folder) =>
{
  const { name, path, programArguments = [], projectFolder = dirname(path), judge } = programCase;
  const { variables = {}, leadsGroup = false, deadlineMs = CASE_DEADLINE_MS } = programCase;
  const program = startProgram(
    path,
    programArguments,
    // A new project listens where APP_ADDRESS says, and an example at the port of APP_PORT. The folder of a test stays
    // behind where its process ends by a failure.
    { ...variables, APP_ADDRESS: `127.0.0.1:${port}`, APP_PORT: String(port), TMPDIR: folder },
    { cwd: projectFolder, detached: leadsGroup },
  );
  const abortController = new AbortController();
  const deadline = sleep(deadlineMs, undefined, { signal: abortController.signal }).then(() =>
  {
    throw new Error(`it did not end within ${deadlineMs} ms`);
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

    if (leadsGroup)
    {
      killGroup(program);
      // It closes once no process of the group holds its output any more.
      await program.ending;
    }
    else if (isRunning(program))
    {
      program.child.kill('SIGKILL');
    }
  }
};

// Runs the cases that buildCases gives for a folder which is there until the last one ends, all at once, and reports
// under the name of the script. A program runs in the folder it lies in, unless its case has a projectFolder. One that
// starts others has leadsGroup in its case, so that they end with it.
export const checkCases = async (scriptName, buildCases) =>
{
  const folder = mkdtempSync(join(tmpdir(), 'rattlevel_cases_'));

  try
  {
    const cases = buildCases(folder);
    const ports = await findFreePorts(cases.length);
    const outcomes = await Promise.all(cases.map((programCase, index) => runCase(programCase, ports[index], folder)));
    const faults = outcomes.filter((outcome) => outcome !== undefined);

    reportFaults(faults.map((fault) => `${scriptName}: ${fault}`));

    if (faults.length === 0)
    {
      console.log(`${scriptName}: ${cases.length} cases passed`);
    }
  }
  finally
  {
    rmSync(folder, { recursive: true, force: true });
  }
};
