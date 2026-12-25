import type { ReactNode } from 'react';

import type { Kind } from '../types';
import { kindLabels } from './kinds';

type ToolPhotoProps = { address: string | null; kind: Kind; description: string };

export const ToolPhoto = ({ address, kind, description }: ToolPhotoProps): ReactNode => {
  if (address === null) {
    return (
      <div className="photo" aria-hidden="true">
        {kindLabels[kind]}
      </div>
    );
  }

  return <img className="photo" src={address} alt={description} loading="lazy" />;
};
