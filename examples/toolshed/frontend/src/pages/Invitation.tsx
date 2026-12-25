import { useForm, usePage } from '@inertiajs/react';
import type { ReactNode, SubmitEvent } from 'react';

import { Frame } from '../parts/Frame';
import type { Pages } from '../types';

const InvitationPage = ({ shed, email }: Pages['Invitation']): ReactNode => {
  // With its query, which holds the signature that the program asks for here too.
  const { url } = usePage();
  const form = useForm({});

  const join = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    form.post(url);
  };

  return (
    <Frame heading={`Join ${shed}`} isNarrow>
      <p>
        Somebody who keeps the shed invited you as {email}. Once you join, you see its tools and may borrow them, and the
        others see your name.
      </p>
      <form onSubmit={join}>
        <button disabled={form.processing}>Join the shed</button>
      </form>
    </Frame>
  );
};

export default InvitationPage;
