import { Form, Link } from '@inertiajs/react';
import type { ReactNode } from 'react';

import { buildShedAddress, SHEDS_ADDRESS } from '../../addresses';
import { Field } from '../../parts/Field';
import { Frame } from '../../parts/Frame';
import type { Pages } from '../../types';

const NewShedForm = (): ReactNode => {
  return (
    <Form<{ name: string }> action={SHEDS_ADDRESS} method="post" options={{ preserveScroll: true }}>
      {({ errors, processing }) => (
        <>
          <Field label="Name of the shed" error={errors.name}>
            {(attributes) => <input {...attributes} name="name" required />}
          </Field>
          <button disabled={processing}>Open a shed</button>
        </>
      )}
    </Form>
  );
};

const ShedsPage = ({ sheds }: Pages['Sheds/Index']): ReactNode => {
  return (
    <Frame heading="Your sheds">
      {sheds.length === 0 && <p>You share no shed yet. Open one, or ask a neighbour to invite you to theirs.</p>}
      <ul className="rows">
        {sheds.map((shed) => (
          <li key={shed.id}>
            <Link href={buildShedAddress(shed.id)}>{shed.name}</Link>
            <span className="hint">{shed.role}</span>
          </li>
        ))}
      </ul>
      <section>
        <h2>A new shed</h2>
        <NewShedForm />
      </section>
    </Frame>
  );
};

export default ShedsPage;
