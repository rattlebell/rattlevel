import { Form, Link } from '@inertiajs/react';
import type { ReactNode } from 'react';

import { buildLoansAddress, buildToolAddress, buildToolsAddress } from '../../addresses';
import { useToolChanges } from '../../live';
import { Day } from '../../parts/Day';
import { DeleteButton } from '../../parts/DeleteButton';
import { Field } from '../../parts/Field';
import { Frame } from '../../parts/Frame';
import { kindLabels } from '../../parts/kinds';
import { ToolForm } from '../../parts/ToolForm';
import { ToolPhoto } from '../../parts/ToolPhoto';
import type { Loan, Pages } from '../../types';

const BorrowForm = ({ address, today }: { address: string; today: string }): ReactNode => {
  return (
    <Form<{ due_on: string }> action={address} method="post" options={{ preserveScroll: true }}>
      {({ errors, processing }) => (
        <>
          <p className="free">Free</p>
          <Field label="You bring it back on" error={errors.due_on}>
            {(attributes) => (
              <input {...attributes} name="due_on" type="date" min={today} defaultValue={today} required />
            )}
          </Field>
          <button disabled={processing}>Borrow it</button>
        </>
      )}
    </Form>
  );
};

const OpenLoan = ({ address, loan }: { address: string; loan: Loan }): ReactNode => {
  return (
    <>
      <p className={loan.is_late ? 'late' : 'taken'}>
        {loan.borrower} has it until <Day date={loan.due_on} />
        {loan.is_late && ', and that day is over'}.
      </p>
      {loan.may_return && (
        <Form action={address} method="delete" options={{ preserveScroll: true }}>
          {({ processing }) => <button disabled={processing}>It is back</button>}
        </Form>
      )}
    </>
  );
};

const ToolPage = ({ shed, tool, today }: Pages['Tools/Show']): ReactNode => {
  const address = buildToolAddress(shed.id, tool.id);
  const loansAddress = buildLoansAddress(shed.id, tool.id);
  const isKeeper = shed.role === 'keeper';
  useToolChanges(shed.id, ['tool']);

  return (
    <Frame heading={tool.name} above={<Link href={buildToolsAddress(shed.id)}>Tools of {shed.name}</Link>}>
      <div className="tool">
        <ToolPhoto address={tool.photo_url} kind={tool.kind} description={`Photo of ${tool.name}`} />
        <div>
          <p className="hint">{kindLabels[tool.kind]}</p>
          <p className="description">{tool.description}</p>
          {tool.loan === null ? (
            <BorrowForm address={loansAddress} today={today} />
          ) : (
            <OpenLoan address={`${loansAddress}/${tool.loan.id}`} loan={tool.loan} />
          )}
          {isKeeper && (
            <section>
              <details>
                <summary>Change the tool</summary>
                <ToolForm address={address} tool={tool} photoLabel="New photo">
                  Change it
                </ToolForm>
              </details>
            </section>
          )}
          {isKeeper && tool.loan === null && (
            <section>
              <DeleteButton address={address} question={`Take ${tool.name} out of the shed for good?`}>
                Take the tool away
              </DeleteButton>
            </section>
          )}
        </div>
      </div>
    </Frame>
  );
};

export default ToolPage;
