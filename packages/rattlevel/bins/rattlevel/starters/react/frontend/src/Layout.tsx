import { Link, usePage } from '@inertiajs/react';
import type { ReactNode } from 'react';

// Around every page. It stays as it is while the visitor goes from one page to another.
export const Layout = ({ children }: { children: ReactNode }): ReactNode => {
  const { status } = usePage().flash;

  return (
    <>
      <header>
        <nav>
          <Link href="/">Home</Link>
          <Link href="/greeting">A greeting</Link>
        </nav>
      </header>
      <main>
        {typeof status === 'string' && <p role="status">{status}</p>}
        {children}
      </main>
    </>
  );
};
