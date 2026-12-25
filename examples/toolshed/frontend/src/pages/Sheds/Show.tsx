import { Link, useForm } from '@inertiajs/react';
import type { ReactNode, SubmitEvent } from 'react';

import { buildShedAddress, buildToolsAddress, SHEDS_ADDRESS } from '../../addresses';
import { Day } from '../../parts/Day';
import { DeleteButton } from '../../parts/DeleteButton';
import { Field } from '../../parts/Field';
import { Frame } from '../../parts/Frame';
import type { Invitation, Pages, Shed } from '../../types';

const InvitationForm = ({ shed }: { shed: Shed }): ReactNode => {
  const form = useForm({ email: '' });

  const inviteGuest = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    form.post(`${buildShedAddress(shed.id)}/invitations`, { preserveScroll: true, onSuccess: () => form.reset() });
  };

  return (
    <form onSubmit={inviteGuest}>
      <Field label="Email of a neighbour" error={form.errors.email}>
        {(attributes) => (
          <input
            {...attributes}
            type="email"
            value={form.data.email}
            onChange={(event) => form.setData('email', event.target.value)}
            autoComplete="off"
            required
          />
        )}
      </Field>
      <button disabled={form.processing}>Invite</button>
    </form>
  );
};

const ShedNameForm = ({ shed }: { shed: Shed }): ReactNode => {
  const form = useForm({ name: shed.name });

  const renameShed = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    form.put(buildShedAddress(shed.id), { preserveScroll: true });
  };

  return (
    <form onSubmit={renameShed}>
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
      <button disabled={form.processing}>Rename</button>
    </form>
  );
};

const KeeperSections = ({ shed, invitations }: { shed: Shed; invitations: Invitation[] }): ReactNode => {
  return (
    <>
      <section>
        <h2>Invitations</h2>
        {invitations.length === 0 && <p className="hint">Nobody is invited now.</p>}
        <ul className="rows">
          {invitations.map((invitation) => (
            <li key={invitation.id}>
              <span>{invitation.email}</span>
              <span className="hint">
                invited on <Day date={invitation.sent_on} />
              </span>
              <DeleteButton
                address={`${buildShedAddress(shed.id)}/invitations/${invitation.id}`}
                question={`Take back the invitation of ${invitation.email}?`}
              >
                Take back<span className="unseen"> the invitation of {invitation.email}</span>
              </DeleteButton>
            </li>
          ))}
        </ul>
        <InvitationForm shed={shed} />
      </section>
      <section>
        <h2>Another name</h2>
        <ShedNameForm shed={shed} />
      </section>
    </>
  );
};

const ShedPage = ({ shed, members, invitations }: Pages['Sheds/Show']): ReactNode => {
  const isKeeper = shed.role === 'keeper';

  return (
    <Frame heading={shed.name} above={<Link href={SHEDS_ADDRESS}>Your sheds</Link>}>
      <p>
        <Link className="button" href={buildToolsAddress(shed.id)}>
          See the tools
        </Link>
      </p>
      <section>
        <h2>Who shares it</h2>
        <ul className="rows">
          {members.map((membership) => (
            <li key={membership.id}>
              <span>{membership.name}</span>
              <span className="hint">{membership.role}</span>
              {isKeeper && membership.role === 'member' && (
                <DeleteButton
                  address={`${buildShedAddress(shed.id)}/members/${membership.id}`}
                  question={`Take ${membership.name} out of the shed?`}
                >
                  Take out<span className="unseen"> {membership.name}</span>
                </DeleteButton>
              )}
            </li>
          ))}
        </ul>
      </section>
      {isKeeper && <KeeperSections shed={shed} invitations={invitations} />}
    </Frame>
  );
};

export default ShedPage;
