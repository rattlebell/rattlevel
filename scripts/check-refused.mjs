// Holds each program in tests/refused to the errors its comments name, with no argument: a line that ends in
// `//~ <text>` is refused with an error that holds the text, and no other line is refused. So what a type of a package
// keeps out stays out. Each program builds in place of src/main.rt, with the dependencies of the test program, in a
// folder below tests/.rattlebell, which no commit holds. Exit 0 is a pass.
import { spawnSync } from "node:child_process";
import { copyFileSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const tests = join(root, "tests");
const project = join(tests, ".rattlebell", "refused");
const bell = join(root, "node_modules", ".bin", "bell");

const runBell = (...command) => {
  const run = spawnSync(bell, command, { cwd: project, encoding: "utf8" });
  if (run.error) throw run.error;
  return { hasPassed: run.status === 0, output: run.stdout + run.stderr };
};

/** Makes the folder of the project, whose path dependencies lie two folders further away. */
const prepareProject = () => {
  rmSync(project, { recursive: true, force: true });
  mkdirSync(join(project, "src"), { recursive: true });
  const manifest = JSON.parse(readFileSync(join(tests, "rattlebell.json"), "utf8"));
  for (const wanted of Object.values(manifest.dependencies)) {
    if (wanted.path) wanted.path = join("../..", wanted.path);
  }
  writeFileSync(join(project, "rattlebell.json"), JSON.stringify(manifest, null, 2));
  for (const install of [runBell("toolchain", "install"), runBell("install")]) {
    if (!install.hasPassed) throw new Error(`the install failed in ${project}:\n${install.output}`);
  }
};

/** The errors of the compiler by the number of their line, each as its message. */
const readErrors = (output) => {
  const errors = new Map();
  for (const [, message, line] of output.matchAll(/^error: (.*)\n +--> .*\/src\/main\.rt:(\d+):\d+$/gm)) {
    errors.set(Number(line), [...(errors.get(Number(line)) ?? []), message]);
  }
  return errors;
};

/** The texts the comments of a program name, by the number of their line. */
const readDueTexts = (source) => {
  const lines = source.split("\n").map((line, index) => [index + 1, line.split("//~ ")[1]]);
  return new Map(lines.filter(([, text]) => text !== undefined));
};

const findFaults = (file) => {
  const source = readFileSync(join(tests, file), "utf8");
  copyFileSync(join(tests, file), join(project, "src", "main.rt"));
  const build = runBell("build");
  const due = readDueTexts(source);
  const errors = readErrors(build.output);
  if (due.size === 0) return [`${file}: names no error`];
  if (build.hasPassed) return [`${file}: builds`];
  if (errors.size === 0) return [`${file}: fails without an error in the program:\n${build.output}`];
  const missing = [...due].filter(([line, text]) => !(errors.get(line) ?? []).some((error) => error.includes(text)));
  const unexpected = [...errors].filter(([line]) => !due.has(line));
  return [
    ...missing.map(([line, text]) => `${file}:${line}: not refused with "${text}", but with ${JSON.stringify(errors.get(line) ?? [])}`),
    ...unexpected.map(([line, messages]) => `${file}:${line}: refused with ${JSON.stringify(messages)}`),
  ];
};

const files = globSync("refused/**/*.rt", { cwd: tests }).sort();
prepareProject();
const faults = files.flatMap(findFaults);
if (faults.length > 0) {
  console.error(faults.join("\n"));
  process.exit(1);
}
console.log(`check-refused.mjs: ${files.length} programs are refused as they say`);
