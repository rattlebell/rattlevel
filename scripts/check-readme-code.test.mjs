import { describe } from 'node:test';

import { itJudgesFiles } from './test-root-check.mjs';

const readmeFile = 'packages/rattlevel/README.md';

const blockOf = (code, language = 'rust') => `\`\`\`${language}\n${code}\`\`\`\n`;

const faults = {
  rust: 'this code stands in no source of examples/tour/src, tests/src/rattlevel.rt, or the starters of a new ' +
    'project, so nothing compiles it',
  html: 'this code stands in no template of examples/tour/views, so nothing renders it',
};

// One test: the check of this README beside these sources names the blocks of the language at these lines and no other,
// and accepts it when there is none.
const itJudges = (name, readme, sources, blockLines, language = 'rust') =>
{
  const faultLines = blockLines.map((line) => `${readmeFile}:${line}: ${faults[language]}`);

  itJudgesFiles('check-readme-code.mjs', name, { [readmeFile]: readme, ...sources }, faultLines);
};

describe('check-readme-code.mjs', () =>
{
  itJudges(
    'accepts a block in the tour, one in the tests, and one in a folder below',
    `# Title\n\n${blockOf('let a = 1;\n')}\n${blockOf('let b = 2;\n')}\n${blockOf('let c = 3;\n')}`,
    {
      'examples/tour/src/main.rt': 'fn main() {\n    let a = 1;\n}\n',
      'tests/src/rattlevel.rt': 'fn run() {\n    let b = 2;\n}\n',
      'examples/tour/src/checks/club.rt': 'let c = 3;\n',
    },
    [],
  );

  itJudges(
    'accepts a block of a starter under the name of the project of the guide, and refuses the placeholder',
    `${blockOf('println!("club: passed");\n')}\n${blockOf('println!("app_name: passed");\n')}`,
    {
      'packages/rattlevel/bins/rattlevel/starters/common/src/checks.rt': 'println!("app_name: passed");\n',
    },
    [6],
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
    'accepts a block of HTML in a template of the tour, and one in a folder below',
    `${blockOf('<h1>Walks</h1>\n', 'html')}\n${blockOf('<p>Hello</p>\n', 'html')}`,
    {
      'examples/tour/views/walks.html': '<main>\n  <h1>Walks</h1>\n</main>\n',
      'examples/tour/views/mail/news.html': '<p>Hello</p>\n',
    },
    [],
  );

  itJudges(
    'refuses a block of HTML that a source of Rust alone holds',
    blockOf('<h1>Walks</h1>\n', 'html'),
    { 'examples/tour/src/main.rt': '<h1>Walks</h1>\n' },
    [2],
    'html',
  );

  itJudges(
    'refuses a block of Rust that a template alone holds',
    blockOf('let a = 1;\n'),
    { 'examples/tour/views/walks.html': 'let a = 1;\n' },
    [2],
  );

  itJudges(
    'leaves out a block of another language',
    `${blockOf('src/main.rt\n', 'text')}\n${blockOf('bell build\n', 'sh')}`,
    { 'examples/tour/src/main.rt': '' },
    [],
  );
});
