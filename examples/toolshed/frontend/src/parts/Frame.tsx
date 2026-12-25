import { Link, usePage } from '@inertiajs/react';
import type { ReactNode } from 'react';

import { SHEDS_ADDRESS } from '../addresses';

// The home page and the sign out are no pages of Inertia, so the browser asks for both itself.
const SiteHeader = (): ReactNode => {
  const { person } = usePage().props;

  if (person === null) {
    return (
      <header className="site">
        <a href="/">Toolshed</a>
        <a href="/sign-in">Sign in</a>
      </header>
    );
  }

  return (
    <header className="site">
      <Link href={SHEDS_ADDRESS}>Toolshed</Link>
      <form method="post" action="/sign-out">
        <span>{person.name}</span>
        <button className="quiet">Sign out</button>
      </form>
    </header>
  );
};

type FrameProps = { heading: string; above?: ReactNode; isNarrow?: boolean; children: ReactNode };

export const Frame = ({ heading, above, isNarrow = false, children }: FrameProps): ReactNode => {
  const { status } = usePage().flash;

  return (
    <>
      <SiteHeader />
      <main className={isNarrow ? 'narrow' : undefined}>
        {above !== undefined && <nav aria-label="Above this page">{above}</nav>}
        <h1>{heading}</h1>
        {status !== undefined && (
          <p className="status" role="status">
            {status}
          </p>
        )}
        {children}
      </main>
    </>
  );
};
