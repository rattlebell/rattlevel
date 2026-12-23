import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { describe, it } from "node:test";

/** Docker whose containers are named by their image, and whose clients answer each line that is no statement. It adds
 *  each command to the file DOCKER_LOG, and what the clients read beside a case. */
const docker = `#!/usr/bin/env bash
set -eu
command=$1
echo "$command \${*: -1}" >>"$DOCKER_LOG"
case $command in
  run)
    while [ "$1" != --cidfile ]; do shift; done
    printf '%s' "\${*: -1}" | tr ':' '-' >"$2"
    ;;
  inspect) printf '%s\\n' "\${*: -1}" | sed 's/-/:/' ;;
  exec)
    [ -z "\${IS_SERVER_SILENT:-}" ] || exit 1
    input=$(cat)
    case $input in
      *"create database"*) printf '%s\\n' "$input" >>"$DOCKER_LOG" ;;
    esac
    printf '%s\\n' "$input" | grep -v ';$' || true
    ;;
esac
`;

/** A sqlite3 that reads the .sqliterc of whoever runs it, unless it is told another file. */
const sqlite = `#!/usr/bin/env bash
[ "$1" != -version ] || { echo "3.45.1 2024-01-30"; exit 0; }
[ "$1" = -init ] || cat "$HOME/.sqliterc"
grep -v ';$'
`;

const runProgram = `#!/usr/bin/env bash
set -eu
[ "$1 $2" = "tests database-scripts" ]
for dialect in postgres mysql mariadb sqlite; do
  mkdir "$3/$dialect"
  echo "create table notes (note text);" >"$3/$dialect/tables.sql"
  printf '%s\\n' "select 1;" "== a case" "1" >"$3/$dialect/cases.sql"
  printf '%s\\n' "== a case" "1" >"$3/$dialect/rows.txt"
done
`;

const workflow = `
      postgres_newest:
        image: postgres:18
      mysql_newest:
        image: mysql:9
`;

const withDatabases = async (environment, use) => {
  const root = mkdtempSync(join(tmpdir(), "check-databases-"));
  const log = join(root, "docker.log");
  const files = {
    ".github/workflows/ci.yml": workflow,
    ".sqliterc": "a header\n",
    "bin/docker": docker,
    "bin/sqlite3": sqlite,
    "scripts/run-program.sh": runProgram,
  };
  try {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text, { mode: 0o755 });
    }
    cpSync(join(import.meta.dirname, "check-databases.sh"), join(root, "scripts", "check-databases.sh"));
    const env = { PATH: `${join(root, "bin")}:${process.env.PATH}`, HOME: root, DOCKER_LOG: log, ...environment };
    const run = spawn(join(root, "scripts", "check-databases.sh"), { env });
    const output = { stdout: "", stderr: "" };
    run.stdout.on("data", (text) => (output.stdout += text));
    run.stderr.on("data", (text) => (output.stderr += text));
    const readLog = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n") : []);
    const waitForExit = async () => {
      const [status, signal] = await once(run, "close");
      return { ...output, hasPassed: status === 0 && signal === null };
    };
    return await use({ run, readLog, waitForExit });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

describe("check-databases.sh", () => {
  it("starts the images of ci.yml, runs the cases in each mode, and removes the containers", async () => {
    await withDatabases({}, async ({ readLog, waitForExit }) => {
      const { stdout, stderr, hasPassed } = await waitForExit();
      assert.equal(stderr, "");
      assert.ok(hasPassed);
      const passed = stdout.split("\n").filter((line) => line.endsWith(": 1 cases passed"));
      assert.equal(passed.filter((line) => line.startsWith("sqlite 3.45.1")).length, 1);
      assert.equal(passed.filter((line) => line.startsWith("postgres:18 after set ")).length, 2);
      assert.equal(passed.filter((line) => line.startsWith("mysql:9 after set ")).length, 3);
      const log = readLog();
      assert.deepEqual(log.filter((line) => line.startsWith("run ")), ["run postgres:18", "run mysql:9"]);
      assert.deepEqual(log.filter((line) => line.startsWith("rm ")).sort(), ["rm mysql-9", "rm postgres-18"]);
      // A sed of BSD would have written the line break between the two as a letter.
      assert.equal(log.filter((line) => line === "create database rattlevel_query;").length, 2);
    });
  });

  it("takes the containers it is given, and leaves them", async () => {
    await withDatabases({ CI: "true", CONTAINERS: "mariadb-11.8" }, async ({ readLog, waitForExit }) => {
      const { stdout, stderr, hasPassed } = await waitForExit();
      assert.equal(stderr, "");
      assert.ok(hasPassed);
      assert.match(stdout, /^mariadb:11\.8 after set /m);
      assert.deepEqual(readLog().filter((line) => /^(run|rm) /.test(line)), []);
    });
  });

  it("fails in CI without a container, and on one of another database", async () => {
    await withDatabases({ CI: "true", CONTAINERS: "" }, async ({ waitForExit }) => {
      const { stderr, hasPassed } = await waitForExit();
      assert.match(stderr, /CONTAINERS is empty/);
      assert.ok(!hasPassed);
    });
    await withDatabases({ CONTAINERS: "redis-8" }, async ({ waitForExit }) => {
      const { stderr, hasPassed } = await waitForExit();
      assert.match(stderr, /redis:8: no database of rattlevel_query/);
      assert.ok(!hasPassed);
    });
  });

  it("removes its containers when it is ended before the servers answer", async () => {
    await withDatabases({ IS_SERVER_SILENT: "true" }, async ({ run, readLog, waitForExit }) => {
      const exit = waitForExit();
      while (!["postgres-18", "mysql-9"].every((name) => readLog().includes(`inspect ${name}`))) await sleep(20);
      run.kill("SIGTERM");
      assert.ok(!(await exit).hasPassed);
      const removed = readLog().filter((line) => line.startsWith("rm "));
      assert.deepEqual(removed.sort(), ["rm mysql-9", "rm postgres-18"]);
    });
  });
});
