import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { withTestScript } from './release/test-repository.mjs';

const readmeFile = 'packages/rattlevel/README.md';

const checkReadmeCode = (files, scriptArguments) =>
  withTestScript(
    files,
    [process.execPath, 'scripts/check-readme-code.mjs', ...scriptArguments],
    {},
    ({ waitForExit }) => waitForExit(),
  );

const blockOf = (code, language = 'rust') => `\`\`\`${language}\n${code}\`\`\`\n`;

// One test: the check of this README beside these sources names the blocks at these lines and no other, and accepts it
// when there is none.
const itJudges = (name, readme, sources, faultLines) =>
{
  it(name, async () =>
  {
    assert.deepEqual(await checkReadmeCode({ [readmeFile]: readme, ...sources }, ['.']), {
      status: faultLines.length > 0 ? 1 : 0,
      stdout: '',
      stderr: faultLines
        .map(
          (line) =>
            `${readmeFile}:${line}: this code stands in no source of examples/tour/src or tests/src/rattlevel, ` +
            'so nothing compiles it\n',
        )
        .join(''),
    });
  });
};

describe('check-readme-code.mjs', () =>
{
  it('refuses a call without the root of the checkout', async () =>
  {
    const { status, stdout, stderr } = await checkReadmeCode({}, []);

    assert.deepEqual({ status, stdout }, { status: 1, stdout: '' });
    assert.match(stderr, /check-readme-code\.mjs: usage: node scripts\/check-readme-code\.mjs <root>/u);
  });

  itJudges(
    'accepts a block in the tour, one in the tests, and one in a folder below',
    `# Title\n\n${blockOf('let a = 1;\n')}\n${blockOf('let b = 2;\n')}\n${blockOf('let c = 3;\n')}`,
    {
      'examples/tour/src/main.rt': 'fn main() {\n    let a = 1;\n}\n',
      'tests/src/rattlevel.rt': 'fn run() {\n    let b = 2;\n}\n',
      'tests/src/rattlevel/guide/mail.rt': 'let c = 3;\n',
    },
    [],
  );

  itJudges(
    'names the first line of a block that no source holds as it stands',
    `# Title\n\nText.\n\n${blockOf('let a = 1;\nlet b = 2;\n')}`,
    { 'examples/tour/src/main.rt': 'let a = 1;\n\nlet b = 2;\n' },
    [6],
  );

  itJudges(
    'compares a block up to the indentation that all of its lines share, and an empty line as one without any',
    '- An item:\n\n  ```rust\n  fn run() {\n\n      go();\n  }\n  ```\n',
    { 'examples/tour/src/main.rt': 'mod a {\n    fn run() {\n\n        go();\n    }\n}\n' },
    [],
  );

  itJudges(
    'refuses a block whose lines stand deeper than each other in another way',
    blockOf('fn run() {\n    go();\n}\n'),
    { 'examples/tour/src/main.rt': 'fn run() {\ngo();\n}\n' },
    [2],
  );

  itJudges(
    'leaves out a block of another language',
    `${blockOf('src/main.rt\n', 'text')}\n${blockOf('bell build\n', 'sh')}`,
    { 'examples/tour/src/main.rt': '' },
    [],
  );
});
