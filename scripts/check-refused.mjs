// Holds each program in tests/refused to the errors its comments name, with no argument: a line that ends in
// `//~ <text>` is refused, by errors that all hold the text, and no other line is refused. So what a type of a package
// keeps out stays out. Each program builds in place of src/main.rt, with the dependencies of the test program and their
// lock, in a folder below tests/.rattlebell, which no commit holds. Exit 0 is a pass.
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

/** Copies a manifest or a lock of the test program into the project, which lies two folders further below. */
const copyWithMovedPaths = (file) => {
  const movePath = (key, value) => (key === "path" ? join("../..", value) : value);
  const content = JSON.parse(readFileSync(join(tests, file), "utf8"), movePath);
  writeFileSync(join(project, file), `${JSON.stringify(content, null, 2)}\n`);
};

const prepareProject = () => {
  rmSync(project, { recursive: true, force: true });
  mkdirSync(join(project, "src"), { recursive: true });
  copyWithMovedPaths("rattlebell.json");
  copyWithMovedPaths("rattlebell.lock");
  for (const command of [["toolchain", "install"], ["install"]]) {
    const install = runBell(...command, "--frozen-lockfile");
    if (!install.hasPassed) throw new Error(`the install failed in ${project}:\n${install.output}`);
  }
};

const readErrors = (output) => {
  const found = output.matchAll(/^error: (.*)\n +--> .*\/src\/main\.rt:(\d+):\d+$/gm);
  return [...found].map(([, message, line]) => ({ line: Number(line), message }));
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
  if (errors.length === 0) return [`${file}: fails without an error in the program:\n${build.output}`];
  const missing = [...due].filter(([dueLine]) => !errors.some(({ line }) => line === dueLine));
  const unexpected = errors.filter(({ line, message }) => !due.has(line) || !message.includes(due.get(line)));
  return [
    ...missing.map(([line, text]) => `${file}:${line}: not refused with "${text}"`),
    ...unexpected.map(({ line, message }) => {
      const dueText = due.has(line) ? `, and due is "${due.get(line)}"` : "";
      return `${file}:${line}: refused with "${message}"${dueText}`;
    }),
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
