import { Form, Link } from '@inertiajs/react';
import type { ReactNode } from 'react';

import { buildShedAddress, buildToolsAddress, SHEDS_ADDRESS } from '../../addresses';
import { Day } from '../../parts/Day';
import { DeleteButton } from '../../parts/DeleteButton';
import { Field } from '../../parts/Field';
import { Frame } from '../../parts/Frame';
import type { Invitation, Pages, Shed } from '../../types';

const InvitationForm = ({ shed }: { shed: Shed }): ReactNode => {
  return (
    <Form<{ email: string }>
      action={`${buildShedAddress(shed.id)}/invitations`}
      method="post"
      options={{ preserveScroll: true }}
      resetOnSuccess
    >
      {({ errors, processing }) => (
        <>
          <Field label="Email of a neighbour" error={errors.email}>
            {(attributes) => <input {...attributes} name="email" type="email" autoComplete="off" required />}
          </Field>
          <button disabled={processing}>Invite</button>
        </>
      )}
    </Form>
  );
};

const ShedNameForm = ({ shed }: { shed: Shed }): ReactNode => {
  return (
    <Form<{ name: string }> action={buildShedAddress(shed.id)} method="put" options={{ preserveScroll: true }}>
      {({ errors, processing }) => (
        <>
          <Field label="Name of the shed" error={errors.name}>
            {(attributes) => <input {...attributes} name="name" defaultValue={shed.name} required />}
          </Field>
          <button disabled={processing}>Rename</button>
        </>
      )}
    </Form>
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
