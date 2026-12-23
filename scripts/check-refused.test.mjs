import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";

/** A bell that refuses a manifest or a lock without the moved path, an install that may change the lock, and each
 *  program with the errors it holds behind `//! `. */
const bell = `#!/usr/bin/env node
const { readFileSync } = require("node:fs");
const [command] = process.argv.slice(2);
if (command === "build") {
  const lines = readFileSync("src/main.rt", "utf8").split("\\n").filter((line) => line.startsWith("//! "));
  for (const line of lines) {
    const [number, message] = line.slice(4).split(": ");
    console.error("error: " + message + "\\n   --> /project/src/main.rt:" + number + ":5\\n");
  }
  process.exit(lines.length > 0 ? 1 : 0);
}
const manifest = JSON.parse(readFileSync("rattlebell.json", "utf8"));
const lock = JSON.parse(readFileSync("rattlebell.lock", "utf8"));
const paths = [manifest.dependencies.rattlebell__hex.path, lock.packages.rattlebell__hex.path];
const isFrozen = process.argv.includes("--frozen-lockfile");
process.exit(isFrozen && paths.every((path) => path === "../../../packages/hex") ? 0 : 1);
`;

const checkProgram = (program) => {
  const root = mkdtempSync(join(tmpdir(), "check-refused-"));
  const dependency = { rattlebell__hex: { path: "../packages/hex" } };
  const files = {
    "node_modules/.bin/bell": bell,
    "tests/rattlebell.json": JSON.stringify({ dependencies: dependency }),
    "tests/rattlebell.lock": JSON.stringify({ packages: dependency }),
    "tests/refused/hex/program.rt": program,
  };
  try {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text, { mode: 0o755 });
    }
    cpSync(join(import.meta.dirname, "check-refused.mjs"), join(root, "scripts", "check-refused.mjs"));
    const run = spawnSync(process.execPath, [join(root, "scripts", "check-refused.mjs")], { encoding: "utf8" });
    return { status: run.status, stderr: run.stderr };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

describe("check-refused.mjs", () => {
  it("passes a program that is refused as its comments say", () => {
    const program = "one(); //~ no `one`\ntwo(); //~ no `two`\n//! 1: no `one` here\n//! 2: no `two` here\n";
    assert.deepEqual(checkProgram(program), { status: 0, stderr: "" });
  });

  it("names a second error on a line that names one", () => {
    const run = checkProgram("one(); //~ no `one`\n//! 1: no `one` here\n//! 1: no `other` here\n");
    const fault = 'refused/hex/program.rt:1: refused with "no `other` here", and due is "no `one`"\n';
    assert.deepEqual(run, { status: 1, stderr: fault });
  });

  it("names a line that is refused without a comment, and one that is not refused", () => {
    const run = checkProgram("one(); //~ no `one`\ntwo();\n//! 2: no `two` here\n");
    const faults = [
      'refused/hex/program.rt:1: not refused with "no `one`"',
      'refused/hex/program.rt:2: refused with "no `two` here"',
    ];
    assert.deepEqual(run, { status: 1, stderr: `${faults.join("\n")}\n` });
  });

  it("names a program that builds, and one without a comment", () => {
    assert.match(checkProgram("one(); //~ no `one`\n").stderr, /program\.rt: builds/);
    assert.match(checkProgram("one();\n//! 1: no `one` here\n").stderr, /program\.rt: names no error/);
  });
});
