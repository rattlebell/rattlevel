import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';

import { withTestRepository } from './release/test-repository.mjs';

const checkModulesPath = join(import.meta.dirname, 'check-modules.mjs');

// The path of a file of the package hex, as the check names it.
const inSource = (path) => `packages/hex/src/${path}`;

// Writes each file under packages/hex/src of the repository, by its path below that folder.
const writeSource = async (repositoryFolder, files) =>
{
  for (const [path, text] of Object.entries(files))
  {
    const filePath = join(repositoryFolder, inSource(path));

    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, text);
  }
};

const runCheckModules = (repositoryFolder) =>
{
  const run = spawnSync(process.execPath, [checkModulesPath, repositoryFolder], { encoding: 'utf8' });

  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
};

const assertAccepted = (run) =>
{
  assert.deepEqual(run, { status: 0, stdout: '', stderr: '' });
};

const assertRefused = (run, faultLines) =>
{
  assert.deepEqual(
    { status: run.status, stdout: run.stdout, lines: run.stderr.trimEnd().split('\n') },
    { status: 1, stdout: '', lines: faultLines },
  );
};

const circleOf = (...paths) => `${paths.map(inSource).join(' uses ')}, a circle, which rule 10 forbids`;

const throughListerFault = (path, name) =>
  `${inSource(path)}: names ${name} through the module that lists it, ` +
  'where rule 10 asks for the path of the module that holds it';

const starFault = (path) => `${inSource(path)}: brings in names by a *, where rule 10 asks for each name`;

const wholeListerFault = (path) =>
  `${inSource(path)}: names the module that lists it as a whole, where rule 10 asks for a name of it`;

describe('check-modules.mjs', () =>
{
  it('refuses a call without the root of the checkout', () =>
  {
    const run = spawnSync(process.execPath, [checkModulesPath], { encoding: 'utf8' });

    assert.deepEqual({ status: run.status, stdout: run.stdout }, { status: 1, stdout: '' });
    assert.match(run.stderr, /check-modules\.mjs: usage: node scripts\/check-modules\.mjs <root>/u);
  });

  it('refuses two modules that use each other by super::', async () =>
  {
    await withTestRepository(async (repositoryFolder) =>
    {
      await writeSource(repositoryFolder, {
        'lib.rt': 'mod p;\nmod q;\n',
        'p.rt': 'use super::q::Q;\n',
        'q.rt': 'use super::p::P;\n',
      });

      assertRefused(runCheckModules(repositoryFolder), [
        `${inSource('p.rt')}: names super::, where rule 10 asks for the path of a module`,
        `${inSource('q.rt')}: names super::, where rule 10 asks for the path of a module`,
      ]);
    });
  });

  it('refuses a path through a name that src/lib.rt gives on from another module', async () =>
  {
    await withTestRepository(async (repositoryFolder) =>
    {
      await writeSource(repositoryFolder, {
        'lib.rt': 'mod a;\nmod b;\npub use b::B;\n',
        'a.rt': 'use crate::B;\n',
        'b.rt': 'use crate::a::A;\n',
      });

      assertRefused(runCheckModules(repositoryFolder), [
        `${inSource('a.rt')}: names crate::B, where rule 10 asks for the path of a module`,
      ]);
    });
  });

  it('refuses a circle through a module that lists a child', async () =>
  {
    await withTestRepository(async (repositoryFolder) =>
    {
      await writeSource(repositoryFolder, {
        'lib.rt': 'mod a;\nmod r;\n',
        'a.rt': 'use crate::r::P;\n',
        'r.rt': 'mod p;\npub use p::P;\n',
        'r/p.rt': 'use crate::a::A;\n',
      });

      assertRefused(runCheckModules(repositoryFolder), [circleOf('a.rt', 'r.rt', 'r/p.rt', 'a.rt')]);
    });
  });

  it('refuses two modules that use each other by crate::, and names both', async () =>
  {
    await withTestRepository(async (repositoryFolder) =>
    {
      await writeSource(repositoryFolder, {
        'lib.rt': 'mod x;\nmod y;\n',
        'x.rt': 'use crate::y::Y;\n',
        'y.rt': 'use crate::x::X;\n',
      });

      assertRefused(runCheckModules(repositoryFolder), [circleOf('x.rt', 'y.rt', 'x.rt')]);
    });
  });

  it('refuses a child that names a type re-exported from a child, through the module that lists it', async () =>
  {
    await withTestRepository(async (repositoryFolder) =>
    {
      await writeSource(repositoryFolder, {
        'lib.rt': 'mod r;\n',
        'r.rt': 'mod p;\nmod q;\npub use p::P;\npub use q::Q;\n',
        'r/p.rt': 'use crate::r::Q;\n',
        'r/q.rt': 'use crate::r::P;\n',
      });

      assertRefused(runCheckModules(repositoryFolder), [
        throughListerFault('r/p.rt', 'Q'),
        throughListerFault('r/q.rt', 'P'),
      ]);
    });
  });

  it('refuses a module that gives on a child by a star', async () =>
  {
    await withTestRepository(async (repositoryFolder) =>
    {
      await writeSource(repositoryFolder, {
        'lib.rt': 'mod r;\n',
        'r.rt': 'mod p;\nmod q;\npub use p::*;\n',
        'r/p.rt': 'use crate::r::q::Q;\n',
        'r/q.rt': 'use crate::r::P;\n',
      });

      assertRefused(runCheckModules(repositoryFolder), [starFault('r.rt')]);
    });
  });

  it('refuses a child that names a module of the module that lists it, through a group of braces', async () =>
  {
    await withTestRepository(async (repositoryFolder) =>
    {
      await writeSource(repositoryFolder, {
        'lib.rt': 'mod r;\n',
        'r.rt': 'mod p;\nmod q;\n',
        'r/p.rt': 'use crate::r::{q};\n',
        'r/q.rt': 'use crate::r::p::P;\n',
      });

      assertRefused(runCheckModules(repositoryFolder), [throughListerFault('r/p.rt', 'q')]);
    });
  });

  it('refuses a module that gives on a child by a star in a longer path', async () =>
  {
    await withTestRepository(async (repositoryFolder) =>
    {
      await writeSource(repositoryFolder, {
        'lib.rt': 'mod r;\n',
        'r.rt': 'mod p;\npub use crate::r::p::*;\n',
        'r/p.rt': 'pub struct P;\n',
      });

      assertRefused(runCheckModules(repositoryFolder), [starFault('r.rt')]);
    });
  });

  const givenOnCases = [
    { name: 'a path from crate', line: 'pub use crate::r::p::P;' },
    { name: 'a path from self', line: 'pub use self::p::P;' },
    { name: 'a group over lines', line: 'pub(crate) use crate::r::p::{\n    P,\n};' },
  ];

  for (const testCase of givenOnCases)
  {
    it(`refuses a child that names a name its parent gives on, for ${testCase.name}`, async () =>
    {
      await withTestRepository(async (repositoryFolder) =>
      {
        await writeSource(repositoryFolder, {
          'lib.rt': 'mod r;\n',
          'r.rt': `mod p;\nmod q;\n${testCase.line}\n`,
          'r/p.rt': 'pub struct P;\n',
          'r/q.rt': 'use crate::r::P;\n',
        });

        assertRefused(runCheckModules(repositoryFolder), [throughListerFault('r/q.rt', 'P')]);
      });
    });
  }

  const childStarCases = [
    { name: 'a star', line: 'use crate::r::*;' },
    { name: 'a star in a group', line: 'use crate::r::{*};' },
    { name: 'a star in a group over lines', line: 'use crate::r::{\n    *,\n};' },
  ];

  for (const testCase of childStarCases)
  {
    it(`refuses a child that brings in names of its parent by a star, for ${testCase.name}`, async () =>
    {
      await withTestRepository(async (repositoryFolder) =>
      {
        await writeSource(repositoryFolder, {
          'lib.rt': 'mod r;\n',
          'r.rt': 'mod p;\nmod q;\npub use p::P;\n',
          'r/p.rt': 'pub struct P;\n',
          'r/q.rt': `${testCase.line}\n`,
        });

        assertRefused(runCheckModules(repositoryFolder), [starFault('r/q.rt')]);
      });
    });
  }

  const wholeListerCases = [
    { name: 'a path', line: 'use crate::r;' },
    { name: 'a path under an alias', line: 'use crate::r as parent;' },
    { name: 'a group that holds self', line: 'use crate::r::{self};' },
    { name: 'a group that holds self under an alias', line: 'use crate::r::{self as parent};' },
  ];

  for (const testCase of wholeListerCases)
  {
    it(`refuses a child that names the module that lists it as a whole, for ${testCase.name}`, async () =>
    {
      await withTestRepository(async (repositoryFolder) =>
      {
        await writeSource(repositoryFolder, {
          'lib.rt': 'mod r;\n',
          'r.rt': 'mod p;\nmod q;\n',
          'r/p.rt': `${testCase.line}\n`,
          'r/q.rt': '',
        });

        assertRefused(runCheckModules(repositoryFolder), [wholeListerFault('r/p.rt')]);
      });
    });
  }

  const privateImportCases = [
    { name: 'a path', line: 'use crate::s::S;' },
    { name: 'a group', line: 'use crate::s::{S};' },
    { name: 'a group under an alias', line: 'use crate::s::{T as S};' },
  ];

  for (const testCase of privateImportCases)
  {
    it(`refuses a child that names a name its parent brings in by a private use, for ${testCase.name}`, async () =>
    {
      await withTestRepository(async (repositoryFolder) =>
      {
        await writeSource(repositoryFolder, {
          'lib.rt': 'mod r;\nmod s;\n',
          'r.rt': `mod p;\n${testCase.line}\n`,
          'r/p.rt': 'use crate::r::S;\n',
          's.rt': 'pub struct S;\npub struct T;\nuse crate::r::p::P;\n',
        });

        assertRefused(runCheckModules(repositoryFolder), [throughListerFault('r/p.rt', 'S')]);
      });
    });
  }

  it('passes a child that names an item its parent declares, beside other use lines of the parent', async () =>
  {
    await withTestRepository(async (repositoryFolder) =>
    {
      await writeSource(repositoryFolder, {
        'lib.rt': 'mod r;\nmod s;\n',
        'r.rt': 'mod p;\nuse crate::s::S;\npub use crate::s::T as U;\npub trait Own {}\n',
        'r/p.rt': 'use crate::r::Own;\n',
        's.rt': 'pub struct S;\npub struct T;\n',
      });

      assertAccepted(runCheckModules(repositoryFolder));
    });
  });

  // Each case names two modules in one use line, by a group of braces.
  const severalCases = [
    { name: 'a path into each of two modules', line: 'use crate::{a::A, b::B};' },
    { name: 'two modules in a group of braces', line: 'use crate::{a, b};' },
  ];

  for (const testCase of severalCases)
  {
    it(`refuses a use line that names several modules, for ${testCase.name}`, async () =>
    {
      await withTestRepository(async (repositoryFolder) =>
      {
        await writeSource(repositoryFolder, {
          'lib.rt': 'mod a;\nmod b;\nmod c;\n',
          'a.rt': 'mod b;\nmod d;\n',
          'a/b.rt': '',
          'a/d.rt': '',
          'b.rt': '',
          'c.rt': `${testCase.line}\n`,
        });

        assertRefused(runCheckModules(repositoryFolder), [
          `${inSource('c.rt')}: names several modules in one use line, where rule 10 asks for a line each`,
        ]);
      });
    });
  }

  it('passes a child that uses the module that lists it', async () =>
  {
    await withTestRepository(async (repositoryFolder) =>
    {
      await writeSource(repositoryFolder, {
        'lib.rt': 'mod extract;\n',
        'extract.rt': 'mod path;\npub trait Extract {}\n',
        'extract/path.rt': 'use crate::extract::Extract;\n',
      });

      assertAccepted(runCheckModules(repositoryFolder));
    });
  });

  it('passes a $crate:: path in a macro, which the scan leaves out', async () =>
  {
    await withTestRepository(async (repositoryFolder) =>
    {
      await writeSource(repositoryFolder, {
        'lib.rt': 'mod a;\nmod m;\n',
        'a.rt': 'use crate::m::make;\n',
        'm.rt': 'macro_rules! make {\n    () => {\n        $crate::a::A\n    };\n}\n',
      });

      assertAccepted(runCheckModules(repositoryFolder));
    });
  });

  it('passes a brace group of items of one module', async () =>
  {
    await withTestRepository(async (repositoryFolder) =>
    {
      await writeSource(repositoryFolder, {
        'lib.rt': 'mod a;\nmod error;\n',
        'a.rt': 'use crate::error::{Error, Result};\n',
        'error.rt': '',
      });

      assertAccepted(runCheckModules(repositoryFolder));
    });
  });
});
