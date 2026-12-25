import assert from 'node:assert/strict';
import { basename } from 'node:path';
import { describe, it } from 'node:test';

import { bracedSeveralPattern, findCratePaths, readFiles, unreadStartPattern } from './root-check.mjs';

const SOURCE = 'examples/toolshed/src';

// The slices of the application, each of which names those before it alone.
const slices = ['accounts', 'sheds', 'tools', 'loans', 'shelf'];

// Of the files beside the slices, what each file of a slice may name, and what its checks may name too.
const sharedModules = ['names'];
const checkModules = ['bench'];

// A slice is the file of its name and the folder of its name.
const readSlice = (slice) => readFiles([`${SOURCE}/${slice}.rt`, `${SOURCE}/${slice}/**/*.rt`]);

const listAllowedModules = (slice, file) => [
  ...slices.slice(0, slices.indexOf(slice) + 1),
  ...sharedModules,
  ...(basename(file) === 'checks.rt' ? checkModules : []),
];

const findFaults = (slice, { file, text }) =>
{
  const allowedModules = listAllowedModules(slice, file);
  const unreadForm = text.match(bracedSeveralPattern) ?? text.match(unreadStartPattern);
  const strayPaths = findCratePaths(text).filter((path) => !allowedModules.includes(path.split('::')[0]));

  return [
    ...(unreadForm === null ? [] : [`${file}: writes ${unreadForm[0]}, where each path starts at crate:: by itself`]),
    ...strayPaths.map((path) => `${file}: names crate::${path}, where it may name ${allowedModules.join(', ')}`),
  ];
};

describe('the slices of toolshed', () =>
{
  it('are the folders of its sources', () =>
  {
    const folders = readFiles(`${SOURCE}/*/**/*.rt`).map(({ file }) => file.split('/')[SOURCE.split('/').length]);

    assert.deepEqual([...new Set(folders)].sort(), slices.toSorted());
  });

  for (const slice of slices)
  {
    it(`${slice} names no slice behind it, and beside the slices what its files may name`, () =>
    {
      assert.deepEqual(readSlice(slice).flatMap((source) => findFaults(slice, source)), []);
    });
  }
});
