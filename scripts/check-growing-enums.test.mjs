import { describe } from 'node:test';

import { closedEnums } from './check-growing-enums.mjs';
import { itJudgesFiles } from './test-root-check.mjs';

const listFile = 'scripts/check-growing-enums.mjs';

const closedFileOf = (listedName) => `packages/${listedName.replace('::', '/src/closed/')}.rt`;

// A checkout that declares each enum of the list, without the attribute. Every test changes a part.
const completeFiles = Object.fromEntries(
  closedEnums.map((listedName) => [closedFileOf(listedName), `pub enum ${listedName.split('::')[1]} {}\n`]),
);

// One test: the check of the complete checkout with these files in place of its own prints these fault lines and no
// other, and accepts it when there is none.
const itJudges = (name, files, faultLines) =>
  itJudgesFiles('check-growing-enums.mjs', name, { ...completeFiles, ...files }, faultLines);

const faultFile = 'packages/rattlevel_new/src/deep/fault.rt';

const unlistedFault = (name) =>
  `${faultFile}: the public enum ${name} lacks #[non_exhaustive]: give it the attribute, ` +
  `or name rattlevel_new::${name} in closedEnums of ${listFile} under the reason it is closed for`;

const sharedFault = (file, listedName) =>
  `${file}: the public enum ${listedName.split('::')[1]} is not the only one that ${listedName} in closedEnums of ` +
  `${listFile} stands for: give it the attribute #[non_exhaustive] or another name`;

const unneededFault = (listedName) =>
  `${listFile}: closedEnums names ${listedName}, but no public enum of that name lacks #[non_exhaustive]: ` +
  'take the entry out';

describe('check-growing-enums.mjs', () =>
{
  itJudges('accepts the enums of the list without the attribute', {}, []);

  itJudges(
    'accepts the attribute before and behind others, over several lines, and with comments between',
    {
      [faultFile]:
        '#[derive(Clone)]\n#[non_exhaustive]\npub enum First {}\n\n' +
        '#[non_exhaustive]\n/// Why [it] failed.\n#[derive(\n    Clone,\n    Debug,\n)]\n// A note.\n' +
        'pub enum Second {}\n\n' +
        'macro_rules! faults {\n    () => {\n        #[non_exhaustive]\n        pub enum Third {}\n    };\n}\n',
    },
    [],
  );

  itJudges(
    'refuses each enum without the attribute, also in a macro and behind an enum that has it',
    {
      [faultFile]:
        '#[non_exhaustive]\npub enum First {}\n\n#[derive(Clone)]\npub enum Second {}\n\n' +
        'macro_rules! faults {\n    () => {\n        pub enum Third {}\n    };\n}\n',
    },
    [unlistedFault('Second'), unlistedFault('Third')],
  );

  itJudges(
    'takes the attribute in a comment, in a text, and on a variant for none',
    {
      [faultFile]:
        '// #[non_exhaustive]\npub enum First {}\n\n#[doc = "#[non_exhaustive]"]\npub enum Second {}\n\n' +
        'pub enum Third {\n    #[non_exhaustive]\n    Refused {},\n}\n',
    },
    ['First', 'Second', 'Third'].map(unlistedFault),
  );

  itJudges(
    'leaves out an enum that is not public, and one in a comment or a text',
    {
      [faultFile]:
        'enum First {}\npub(crate) enum Second {}\n/// pub enum Third {}\nconst CODE: &str = "pub enum Fourth {}";\n',
    },
    [],
  );

  const [closedEnum] = closedEnums;
  const [closedPackage, closedName] = closedEnum.split('::');

  itJudges(
    'refuses an enum of another package that has a name of the list',
    { [faultFile]: `pub enum ${closedName} {}\n` },
    [unlistedFault(closedName)],
  );

  const unneededCases = [
    { name: 'whose enum is gone', text: '' },
    { name: 'whose enum has the attribute', text: `#[non_exhaustive]\npub enum ${closedName} {}\n` },
  ];

  for (const { name, text } of unneededCases)
  {
    itJudges(`refuses an entry ${name}`, { [closedFileOf(closedEnum)]: text }, [unneededFault(closedEnum)]);
  }

  const namesakeFile = `packages/${closedPackage}/src/namesake.rt`;

  itJudges(
    'refuses two enums that one entry would stand for',
    { [namesakeFile]: `pub enum ${closedName} {}\n` },
    [closedFileOf(closedEnum), namesakeFile].map((file) => sharedFault(file, closedEnum)),
  );

  itJudges(
    'accepts one of the name of an entry in its package that has the attribute',
    { [namesakeFile]: `#[non_exhaustive]\npub enum ${closedName} {}\n` },
    [],
  );
});
