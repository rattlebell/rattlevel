import { describe } from 'node:test';

import { closedEnums } from './check-growing-enums.mjs';
import { buildJudge } from './test-root-check.mjs';

const listFile = 'scripts/check-growing-enums.mjs';

const fileOf = (enumKey) => `packages/${enumKey.split('::')[0].replace('/', '/src/')}.rt`;
const nameOf = (enumKey) => enumKey.split('::')[1];
const declarationOf = (enumKey) => `pub enum ${nameOf(enumKey)} {}\n`;

// A checkout that declares each enum of the list, without the attribute. Every test changes a part.
const completeFiles = Object.fromEntries(
  Object.entries(Object.groupBy(closedEnums, fileOf)).map(([file, enumKeys]) => [
    file,
    enumKeys.map(declarationOf).join(''),
  ]),
);

const itJudges = buildJudge('check-growing-enums.mjs', completeFiles);

const faultModule = 'rattlevel_new/deep/fault';
const faultFile = 'packages/rattlevel_new/src/deep/fault.rt';

const unlistedFault = (enumKey) =>
  `${fileOf(enumKey)}: the public enum ${nameOf(enumKey)} lacks #[non_exhaustive]: give it the attribute, ` +
  `or name ${enumKey} in closedEnums of ${listFile} under the reason it is closed for`;

const unneededFault = (enumKey) =>
  `${listFile}: closedEnums names ${enumKey}, but no public enum of that name lacks #[non_exhaustive]: ` +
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
    [unlistedFault(`${faultModule}::Second`), unlistedFault(`${faultModule}::Third`)],
  );

  itJudges(
    'takes the attribute in a comment, in a text, and on a variant for none',
    {
      [faultFile]:
        '// #[non_exhaustive]\npub enum First {}\n\n#[doc = "#[non_exhaustive]"]\npub enum Second {}\n\n' +
        'pub enum Third {\n    #[non_exhaustive]\n    Refused {},\n}\n',
    },
    ['First', 'Second', 'Third'].map((name) => unlistedFault(`${faultModule}::${name}`)),
  );

  itJudges(
    'leaves out an enum that is not public, and one in a comment or a text',
    {
      [faultFile]:
        'enum First {}\npub(crate) enum Second {}\n/// pub enum Third {}\nconst CODE: &str = "pub enum Fourth {}";\n',
    },
    [],
  );

  itJudges(
    'leaves out an enum in a comment that holds another one, and reads the one behind it',
    { [faultFile]: '/* old /* older */ pub enum Gone { A } */\npub enum First {}\n' },
    [unlistedFault(`${faultModule}::First`)],
  );

  const [closedEnum] = closedEnums;
  const closedFile = fileOf(closedEnum);
  const closedDeclaration = declarationOf(closedEnum);
  const [closedPackage] = closedEnum.split('/');

  const namesakeCases = [
    { place: 'another package', enumKey: `${faultModule}::${nameOf(closedEnum)}` },
    { place: 'another module of the same package', enumKey: `${closedPackage}/deep/namesake::${nameOf(closedEnum)}` },
  ];

  for (const { place, enumKey } of namesakeCases)
  {
    itJudges(
      `refuses an enum of the name of an entry in ${place}`,
      { [fileOf(enumKey)]: declarationOf(enumKey) },
      [unlistedFault(enumKey)],
    );
  }

  const unneededCases = [
    { name: 'whose enum is gone', declaration: '' },
    { name: 'whose enum has the attribute', declaration: `#[non_exhaustive]\n${closedDeclaration}` },
  ];

  for (const { name, declaration } of unneededCases)
  {
    itJudges(
      `refuses an entry ${name}`,
      { [closedFile]: completeFiles[closedFile].replace(closedDeclaration, declaration) },
      [unneededFault(closedEnum)],
    );
  }
});
