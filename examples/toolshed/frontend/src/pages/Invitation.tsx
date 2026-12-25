import { Form, usePage } from '@inertiajs/react';
import type { ReactNode } from 'react';

import { Frame } from '../parts/Frame';
import type { Pages } from '../types';

const InvitationPage = ({ shed, email }: Pages['Invitation']): ReactNode => {
  // With its query, which holds the signature that the program asks for here too.
  const { url } = usePage();

  return (
    <Frame heading={`Join ${shed}`} isNarrow>
      <p>
        Somebody who keeps the shed invited you as {email}. Once you join, you see its tools and may borrow them, and the
        others see your name.
      </p>
      <Form action={url} method="post">
        {({ processing }) => <button disabled={processing}>Join the shed</button>}
      </Form>
    </Frame>
  );
};

export default InvitationPage;
