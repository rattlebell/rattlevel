import { Link, usePage } from '@inertiajs/react';
import type { ReactNode } from 'react';

import { SHEDS_ADDRESS } from '../addresses';
import { Frame } from '../parts/Frame';
import type { Pages } from '../types';

const ErrorPage = ({ status, message }: Pages['Error']): ReactNode => {
  const { person } = usePage().props;

  return (
    <Frame heading={message} isNarrow>
      <p className="hint">Error {status}</p>
      <p>{person === null ? <a href="/">To the first page</a> : <Link href={SHEDS_ADDRESS}>To your sheds</Link>}</p>
    </Frame>
  );
};

export default ErrorPage;
