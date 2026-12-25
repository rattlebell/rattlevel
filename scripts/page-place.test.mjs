import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { formatPagePlace, hasPageLinks } from '../examples/toolshed/frontend/src/parts/pagePlace.ts';

const FIRST_PAGE_URL = '/sheds/1/tools?page=1';
const SECOND_PAGE_URL = '/sheds/1/tools?page=2';

const cases = [
  {
    name: 'shows no links beside the only page',
    page: { current_page: 1, last_page: 1, prev_page_url: null, next_page_url: null },
    hasLinks: false,
    place: 'Page 1 of 1',
  },
  {
    name: 'shows the links on the first of two pages',
    page: { current_page: 1, last_page: 2, prev_page_url: null, next_page_url: SECOND_PAGE_URL },
    hasLinks: true,
    place: 'Page 1 of 2',
  },
  {
    name: 'shows the way back from a page behind the last one, and says that it is empty',
    page: { current_page: 2, last_page: 1, prev_page_url: FIRST_PAGE_URL, next_page_url: null },
    hasLinks: true,
    place: 'Page 2 is empty',
  },
];

describe('the links between the pages of a list', () =>
{
  for (const { name, page, hasLinks, place } of cases)
  {
    it(name, () =>
    {
      assert.deepEqual({ hasLinks: hasPageLinks(page), place: formatPagePlace(page) }, { hasLinks, place });
    });
  }
});
