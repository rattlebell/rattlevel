import type { Page } from '../types';

// A page is behind the last one once the only row on it goes, and then the link to the one before leads back.
//
// The test of this file runs it in Node.js as it stands, so it imports types alone.
export const hasPageLinks = (page: Pick<Page<unknown>, 'prev_page_url' | 'next_page_url'>): boolean => {
  return page.prev_page_url !== null || page.next_page_url !== null;
};

export const formatPagePlace = (page: Pick<Page<unknown>, 'current_page' | 'last_page'>): string => {
  if (page.current_page > page.last_page) {
    return `Page ${page.current_page} is empty`;
  }

  return `Page ${page.current_page} of ${page.last_page}`;
};
