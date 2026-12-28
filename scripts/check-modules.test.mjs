import { describe } from 'node:test';

import { itJudgesFiles } from './test-root-check.mjs';

// The path of a file of the package hex, as the check names it.
const inSource = (path) => `packages/hex/src/${path}`;

const dialectLine = '#![dialect(Rust)]\n';

// One test: the check of these files under packages/hex/src prints these fault lines and no other, and accepts the
// files when there is none. Each file but lib.rt gets the line of the dialect before its text.
const itJudges = (name, files, faultLines) =>
{
  const sourceFiles = Object.entries(files).map(([path, text]) => [
    inSource(path),
    path === 'lib.rt' ? text : dialectLine + text,
  ]);

  itJudgesFiles('check-modules.mjs', name, Object.fromEntries(sourceFiles), faultLines);
};

const circleOf = (...paths) => `${paths.map(inSource).join(' uses ')}, a circle, which rule 10 forbids`;

const noModuleFault = (path, named) => `${inSource(path)}: names ${named}, where rule 10 asks for the path of a module`;

// The fault of a child of the module r.
const throughListerFault = (path, named) =>
  `${inSource(path)}: names ${named}, ` +
  'where rule 10 asks for an item that crate::r declares itself, or for the path of another module';

describe('check-modules.mjs', () =>
{
  const noDialectCases = [
    { name: 'a module without it', text: 'pub struct A;\n' },
    { name: 'a module with it below another line', text: `\n${dialectLine}` },
    { name: 'a module with more on the line', text: '#![dialect(Rust)] // Rust\n' },
  ];

  for (const testCase of noDialectCases)
  {
    itJudgesFiles(
      'check-modules.mjs',
      `refuses a module that does not start with the line of the dialect, for ${testCase.name}`,
      { [inSource('lib.rt')]: 'mod a;\n', [inSource('a.rt')]: testCase.text },
      [
        `${inSource('a.rt')}: does not start with #![dialect(Rust)], ` +
          'which rule 1 asks of every module but src/lib.rt',
      ],
    );
  }

  const unsafeCases = [
    { name: 'a block', text: 'fn read() -> u8 {\n    unsafe { READ }\n}\n' },
    { name: 'an impl', text: 'unsafe impl Send for A {}\n' },
    { name: 'a block behind a comment', text: 'fn read() -> u8 {\n    unsafe /* fine */ { READ }\n}\n' },
    { name: 'a block below a comment', text: 'fn read() -> u8 {\n    unsafe // fine\n    { READ }\n}\n' },
    { name: 'a block between two texts', text: String.raw`fn read() { say("\""); unsafe { say("") } }` },
    { name: 'a block between two quotes', text: `fn read() { say('"'); unsafe { say('"') } }` },
    { name: 'a block between two lifetimes', text: `fn read<'a>() { unsafe { READ as &'a u8 } }` },
  ];

  for (const testCase of unsafeCases)
  {
    itJudges(`refuses unsafe in a module, for ${testCase.name}`, { 'lib.rt': 'mod a;\n', 'a.rt': testCase.text }, [
      `${inSource('a.rt')}: holds unsafe, which rule 6 forbids`,
    ]);
  }

  itJudges('refuses unsafe in src/lib.rt', { 'lib.rt': 'unsafe impl Send for A {}\n' }, [
    `${inSource('lib.rt')}: holds unsafe, which rule 6 forbids`,
  ]);

  const saidUnsafeCases = [
    { name: 'a comment above a function', text: '// Nothing here is unsafe\nfn read() {}\n' },
    { name: 'a comment over lines', text: '/* Nothing here is\nunsafe { } */\nfn read() {}\n' },
    { name: 'a text', text: 'const LINK: &str = "about:invalid#unsafe-url";\n' },
    { name: 'a raw text that holds a quote', text: 'const CODE: &str = r#"say("unsafe { }")"#;\n' },
    { name: 'a longer name', text: 'fn is_unsafe() {}\n' },
  ];

  for (const testCase of saidUnsafeCases)
  {
    itJudges(`passes the word unsafe outside of code, for ${testCase.name}`, { 'a.rt': testCase.text }, []);
  }

  itJudges(
    'refuses two modules that use each other by super::',
    {
      'lib.rt': 'mod p;\nmod q;\n',
      'p.rt': 'use super::q::Q;\n',
      'q.rt': 'use super::p::P;\n',
    },
    [noModuleFault('p.rt', 'super::'), noModuleFault('q.rt', 'super::')],
  );

  itJudges(
    'refuses a path through a name that src/lib.rt gives on from another module',
    {
      'lib.rt': 'mod a;\nmod b;\npub use b::B;\n',
      'a.rt': 'use crate::B;\n',
      'b.rt': 'use crate::a::A;\n',
    },
    [noModuleFault('a.rt', 'crate::B')],
  );

  itJudges(
    'refuses a star on the crate itself',
    {
      'lib.rt': 'mod a;\n',
      'a.rt': 'use crate::*;\n',
    },
    [noModuleFault('a.rt', 'crate::*')],
  );

  itJudges(
    'refuses the crate itself under another name',
    {
      'lib.rt': 'mod a;\n',
      'a.rt': 'use crate as root;\n',
    },
    [noModuleFault('a.rt', 'crate')],
  );

  itJudges(
    'refuses a circle through a module that lists a child',
    {
      'lib.rt': 'mod a;\nmod r;\n',
      'a.rt': 'use crate::r::P;\n',
      'r.rt': 'mod p;\npub use p::P;\n',
      'r/p.rt': 'use crate::a::A;\n',
    },
    [circleOf('a.rt', 'r.rt', 'r/p.rt', 'a.rt')],
  );

  itJudges(
    'refuses two modules that use each other by crate::, and names both',
    {
      'lib.rt': 'mod x;\nmod y;\n',
      'x.rt': 'use crate::y::Y;\n',
      'y.rt': 'use crate::x::X;\n',
    },
    [circleOf('x.rt', 'y.rt', 'x.rt')],
  );

  itJudges(
    'refuses a child that names a type re-exported from a child, through the module that lists it',
    {
      'lib.rt': 'mod r;\n',
      'r.rt': 'mod p;\nmod q;\npub use p::P;\npub use q::Q;\n',
      'r/p.rt': 'use crate::r::Q;\n',
      'r/q.rt': 'use crate::r::P;\n',
    },
    [throughListerFault('r/p.rt', 'crate::r::Q'), throughListerFault('r/q.rt', 'crate::r::P')],
  );

  itJudges(
    'refuses a child that names a name its parent gives on by a star',
    {
      'lib.rt': 'mod r;\n',
      'r.rt': 'mod p;\nmod q;\npub use p::*;\n',
      'r/p.rt': 'use crate::r::q::Q;\n',
      'r/q.rt': 'use crate::r::P;\n',
    },
    [throughListerFault('r/q.rt', 'crate::r::P')],
  );

  itJudges(
    'passes a parent that gives on a child by a star, which no child uses',
    {
      'lib.rt': 'mod r;\n',
      'r.rt': 'mod p;\npub use crate::r::p::*;\n',
      'r/p.rt': 'pub struct P;\n',
    },
    [],
  );

  itJudges(
    'refuses a child that names a module of the module that lists it, through a group of braces',
    {
      'lib.rt': 'mod r;\n',
      'r.rt': 'mod p;\nmod q;\n',
      'r/p.rt': 'use crate::r::{q};\n',
      'r/q.rt': 'use crate::r::p::P;\n',
    },
    [throughListerFault('r/p.rt', 'crate::r::q')],
  );

  const givenOnCases = [
    { name: 'a path from crate', line: 'pub use crate::r::p::P;' },
    { name: 'a path from self', line: 'pub use self::p::P;' },
    { name: 'a group over lines', line: 'pub(crate) use crate::r::p::{\n    P,\n};' },
  ];

  for (const testCase of givenOnCases)
  {
    itJudges(
      `refuses a child that names a name its parent gives on, for ${testCase.name}`,
      {
        'lib.rt': 'mod r;\n',
        'r.rt': `mod p;\nmod q;\n${testCase.line}\n`,
        'r/p.rt': 'pub struct P;\n',
        'r/q.rt': 'use crate::r::P;\n',
      },
      [throughListerFault('r/q.rt', 'crate::r::P')],
    );
  }

  const childStarCases = [
    { name: 'a star', line: 'use crate::r::*;' },
    { name: 'a star in a group', line: 'use crate::r::{*};' },
    { name: 'a star in a group over lines', line: 'use crate::r::{\n    *,\n};' },
  ];

  for (const testCase of childStarCases)
  {
    itJudges(
      `refuses a child that brings in names of its parent by a star, for ${testCase.name}`,
      {
        'lib.rt': 'mod r;\n',
        'r.rt': 'mod p;\nmod q;\npub use p::P;\n',
        'r/p.rt': 'pub struct P;\n',
        'r/q.rt': `${testCase.line}\n`,
      },
      [throughListerFault('r/q.rt', 'crate::r::*')],
    );
  }

  const wholeListerCases = [
    { name: 'a path', line: 'use crate::r;', named: 'crate::r' },
    { name: 'a path under an alias', line: 'use crate::r as parent;', named: 'crate::r' },
    { name: 'a group that holds self', line: 'use crate::r::{self};', named: 'crate::r::self' },
    {
      name: 'a group that holds self under an alias',
      line: 'use crate::r::{self as parent};',
      named: 'crate::r::self',
    },
  ];

  for (const testCase of wholeListerCases)
  {
    itJudges(
      `refuses a child that names the module that lists it as a whole, for ${testCase.name}`,
      {
        'lib.rt': 'mod r;\n',
        'r.rt': 'mod p;\nmod q;\n',
        'r/p.rt': `${testCase.line}\n`,
        'r/q.rt': '',
      },
      [throughListerFault('r/p.rt', testCase.named)],
    );
  }

  const privateImportCases = [
    { name: 'a path', line: 'use crate::s::S;' },
    { name: 'a group', line: 'use crate::s::{S};' },
    { name: 'a group under an alias', line: 'use crate::s::{T as S};' },
    { name: 'a path behind an attribute', line: '#[cfg(unix)] use crate::s::S;' },
  ];

  for (const testCase of privateImportCases)
  {
    itJudges(
      `refuses a child that names a name its parent brings in by a private use, for ${testCase.name}`,
      {
        'lib.rt': 'mod r;\nmod s;\n',
        'r.rt': `mod p;\n${testCase.line}\n`,
        'r/p.rt': 'use crate::r::S;\n',
        's.rt': 'pub struct S;\npub struct T;\nuse crate::r::p::P;\n',
      },
      [throughListerFault('r/p.rt', 'crate::r::S')],
    );
  }

  itJudges(
    'refuses a child that names a method of its parent as an item',
    {
      'lib.rt': 'mod r;\n',
      'r.rt': 'mod p;\npub struct Own;\nimpl Own {\n    pub fn build() {}\n}\n',
      'r/p.rt': 'use crate::r::build;\n',
    },
    [throughListerFault('r/p.rt', 'crate::r::build')],
  );

  itJudges(
    'passes a child that names an item its parent declares, beside other use lines of the parent',
    {
      'lib.rt': 'mod r;\nmod s;\n',
      'r.rt': 'mod p;\nuse crate::s::S;\npub use crate::s::T as U;\npub trait Own {}\n',
      'r/p.rt': 'use crate::r::Own;\n',
      's.rt': 'pub struct S;\npub struct T;\n',
    },
    [],
  );

  const declaredItems = [
    { name: 'Record', line: 'pub struct Record;' },
    { name: 'send', line: 'pub(crate) async fn send() {}' },
    { name: 'measure', line: 'pub const fn measure() {}' },
    { name: 'LIMIT', line: 'const LIMIT: usize = 1;' },
    { name: 'TABLE', line: 'static TABLE: [u8; 1] = [0];' },
    { name: 'Kind', line: 'enum Kind {}' },
    { name: 'Own', line: 'pub trait Own {}' },
    { name: 'Alias', line: 'type Alias = u8;' },
    { name: 'make', line: 'macro_rules! make {\n    () => {};\n}' },
  ];
  const declaredNames = declaredItems.map((item) => item.name);

  const declaredItemsCases = [
    { name: 'a path each', text: declaredNames.map((name) => `use crate::r::${name};\n`).join('') },
    { name: 'a group', text: `use crate::r::{${declaredNames.join(', ')}};\n` },
  ];

  for (const testCase of declaredItemsCases)
  {
    itJudges(
      `passes a child that names each kind of item its parent declares, for ${testCase.name}`,
      {
        'lib.rt': 'mod r;\n',
        'r.rt': `mod p;\n${declaredItems.map((item) => item.line).join('\n')}\n`,
        'r/p.rt': testCase.text,
      },
      [],
    );
  }

  // Each case names two modules in one use line, by a group of braces.
  const severalCases = [
    { name: 'a path into each of two modules', line: 'use crate::{a::A, b::B};' },
    { name: 'two modules in a group of braces', line: 'use crate::{a, b};' },
  ];

  for (const testCase of severalCases)
  {
    itJudges(
      `refuses a use line that names several modules, for ${testCase.name}`,
      {
        'lib.rt': 'mod a;\nmod b;\nmod c;\n',
        'a.rt': 'mod b;\nmod d;\n',
        'a/b.rt': '',
        'a/d.rt': '',
        'b.rt': '',
        'c.rt': `${testCase.line}\n`,
      },
      [`${inSource('c.rt')}: names several modules in one use line, where rule 10 asks for a line each`],
    );
  }

  itJudges(
    'passes a child that uses the module that lists it',
    {
      'lib.rt': 'mod extract;\n',
      'extract.rt': 'mod path;\npub trait Extract {}\n',
      'extract/path.rt': 'use crate::extract::Extract;\n',
    },
    [],
  );

  itJudges(
    'passes a $crate:: path in a macro, which the scan leaves out',
    {
      'lib.rt': 'mod a;\nmod m;\n',
      'a.rt': 'use crate::m::make;\n',
      'm.rt': 'macro_rules! make {\n    () => {\n        $crate::a::A\n    };\n}\n',
    },
    [],
  );

  const exportedMacroCases = [
    { name: 'the attribute alone', attributes: '#[macro_export]' },
    { name: 'an attribute after it', attributes: '#[macro_export]\n#[macro_derive(attributes(database))]' },
    { name: 'an attribute before it', attributes: '/// Makes it.\n#[doc(hidden)]\n#[macro_export]' },
  ];

  for (const testCase of exportedMacroCases)
  {
    const macroText = `${testCase.attributes}\nmacro_rules! Make {\n    () => {};\n}\n`;

    itJudges(
      `passes the path of a macro that a module exports, for ${testCase.name}`,
      {
        'lib.rt': 'mod a;\nmod m;\n',
        'a.rt': '#[derive(crate::Make)]\npub struct A;\n',
        'm.rt': macroText,
      },
      [],
    );

    itJudges(
      `refuses a circle through a macro that a module exports, for ${testCase.name}`,
      {
        'lib.rt': 'mod a;\nmod m;\n',
        'a.rt': 'crate::Make!();\n',
        'm.rt': `use crate::a::A;\n${macroText}`,
      },
      [circleOf('a.rt', 'm.rt', 'a.rt')],
    );
  }

  itJudges(
    'refuses the path of a macro without #[macro_export], beside one that has it',
    {
      'lib.rt': 'mod a;\nmod m;\n',
      'a.rt': 'crate::make!();\n',
      'm.rt': '#[macro_export]\nmacro_rules! other {\n    () => {};\n}\nmacro_rules! make {\n    () => {};\n}\n',
    },
    [noModuleFault('a.rt', 'crate::make')],
  );

  itJudges(
    'passes a brace group of items of one module',
    {
      'lib.rt': 'mod a;\nmod error;\n',
      'a.rt': 'use crate::error::{Error, Result};\n',
      'error.rt': '',
    },
    [],
  );

  const inProgram = (path) => `packages/hex/bins/dump/src/${path}`;

  itJudgesFiles(
    'check-modules.mjs',
    'refuses a circle in a program of a package',
    {
      [inProgram('main.rt')]: `${dialectLine}mod x;\nmod y;\n`,
      [inProgram('x.rt')]: `${dialectLine}use crate::y::Y;\n`,
      [inProgram('y.rt')]: `${dialectLine}use crate::x::X;\n`,
    },
    [`${['x.rt', 'y.rt', 'x.rt'].map(inProgram).join(' uses ')}, a circle, which rule 10 forbids`],
  );

  for (const path of ['main.rt', 'a.rt'])
  {
    itJudgesFiles(
      'check-modules.mjs',
      `refuses a module of a program that does not start with the line of the dialect, for ${path}`,
      {
        [inProgram('main.rt')]: `${dialectLine}mod a;\n`,
        [inProgram('a.rt')]: dialectLine,
        [inProgram(path)]: 'mod b;\n',
        [inProgram('b.rt')]: dialectLine,
        [inProgram('a/b.rt')]: dialectLine,
      },
      [
        `${inProgram(path)}: does not start with #![dialect(Rust)], ` +
          'which rule 1 asks of every module but src/lib.rt',
      ],
    );
  }

  // Taken as one crate, the two would use each other in a circle.
  itJudgesFiles(
    'check-modules.mjs',
    'keeps a program and the library of its package apart, whose modules share their names',
    {
      [inSource('lib.rt')]: 'mod a;\nmod b;\n',
      [inSource('a.rt')]: `${dialectLine}use crate::b::B;\n`,
      [inSource('b.rt')]: dialectLine,
      [inProgram('main.rt')]: `${dialectLine}mod a;\nmod b;\n`,
      [inProgram('a.rt')]: dialectLine,
      [inProgram('b.rt')]: `${dialectLine}use crate::a::A;\n`,
    },
    [],
  );

  itJudgesFiles(
    'check-modules.mjs',
    'refuses a path in a program to a module that the library of its package alone has',
    {
      [inSource('lib.rt')]: 'mod a;\n',
      [inSource('a.rt')]: dialectLine,
      [inProgram('main.rt')]: `${dialectLine}use crate::a::A;\n`,
    },
    [`${inProgram('main.rt')}: names crate::a::A, where rule 10 asks for the path of a module`],
  );
});
