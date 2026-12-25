import { Link } from '@inertiajs/react';
import type { ReactNode } from 'react';

import type { Page } from '../types';
import { formatPagePlace, hasPageLinks } from './pagePlace';

type PageLinksProps = { page: Omit<Page<unknown>, 'data'>; only: string[] };

export const PageLinks = ({ page, only }: PageLinksProps): ReactNode => {
  if (!hasPageLinks(page)) {
    return null;
  }

  return (
    <nav className="pages" aria-label="Pages">
      {page.prev_page_url !== null && (
        <Link href={page.prev_page_url} only={only} preserveState rel="prev">
          Previous
        </Link>
      )}
      <span>{formatPagePlace(page)}</span>
      {page.next_page_url !== null && (
        <Link href={page.next_page_url} only={only} preserveState rel="next">
          Next
        </Link>
      )}
    </nav>
  );
};
