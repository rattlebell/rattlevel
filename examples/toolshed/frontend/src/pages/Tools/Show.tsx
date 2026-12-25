import { Link, useForm } from '@inertiajs/react';
import type { ReactNode, SubmitEvent } from 'react';

import { buildLoansAddress, buildToolAddress, buildToolsAddress } from '../../addresses';
import { useToolChanges } from '../../live';
import { Day } from '../../parts/Day';
import { DeleteButton } from '../../parts/DeleteButton';
import { Field } from '../../parts/Field';
import { Frame } from '../../parts/Frame';
import { kindLabels } from '../../parts/kinds';
import { ToolPhoto } from '../../parts/ToolPhoto';
import type { Loan, Pages } from '../../types';

const BorrowForm = ({ address, today }: { address: string; today: string }): ReactNode => {
  const form = useForm({ due_on: today });

  const borrowTool = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    form.post(address, { preserveScroll: true });
  };

  return (
    <form onSubmit={borrowTool}>
      <p className="free">Free</p>
      <Field label="You bring it back on" error={form.errors.due_on}>
        {(attributes) => (
          <input
            {...attributes}
            type="date"
            min={today}
            value={form.data.due_on}
            onChange={(event) => form.setData('due_on', event.target.value)}
            required
          />
        )}
      </Field>
      <button disabled={form.processing}>Borrow it</button>
    </form>
  );
};

const OpenLoan = ({ address, loan }: { address: string; loan: Loan }): ReactNode => {
  const form = useForm({});

  const bringToolBack = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    form.delete(address, { preserveScroll: true });
  };

  return (
    <>
      <p className={loan.is_late ? 'late' : 'taken'}>
        {loan.borrower} has it until <Day date={loan.due_on} />
        {loan.is_late && ', and that day is over'}.
      </p>
      {loan.may_return && (
        <form onSubmit={bringToolBack}>
          <button disabled={form.processing}>It is back</button>
        </form>
      )}
    </>
  );
};

const ToolPage = ({ shed, tool, today }: Pages['Tools/Show']): ReactNode => {
  const address = buildToolAddress(shed.id, tool.id);
  const loansAddress = buildLoansAddress(shed.id, tool.id);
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
          {shed.role === 'keeper' && tool.loan === null && (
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
