import type { ReactNode } from 'react';

import { kindLabels, kinds } from './kinds';

export const KindOptions = (): ReactNode => {
  return kinds.map((kind) => (
    <option key={kind} value={kind}>
      {kindLabels[kind]}
    </option>
  ));
};
