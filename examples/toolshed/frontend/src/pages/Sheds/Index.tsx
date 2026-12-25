import { Link, useForm } from '@inertiajs/react';
import type { ReactNode, SubmitEvent } from 'react';

import { buildShedAddress, SHEDS_ADDRESS } from '../../addresses';
import { Field } from '../../parts/Field';
import { Frame } from '../../parts/Frame';
import type { Pages } from '../../types';

const NewShedForm = (): ReactNode => {
  const form = useForm({ name: '' });

  const addShed = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    form.post(SHEDS_ADDRESS, { preserveScroll: true });
  };

  return (
    <form onSubmit={addShed}>
      <Field label="Name of the shed" error={form.errors.name}>
        {(attributes) => (
          <input
            {...attributes}
            value={form.data.name}
            onChange={(event) => form.setData('name', event.target.value)}
            required
          />
        )}
      </Field>
      <button disabled={form.processing}>Open a shed</button>
    </form>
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
