import { useForm } from '@inertiajs/react';
import type { ReactNode } from 'react';

type DeleteButtonProps = { address: string; question: string; children: ReactNode };

export const DeleteButton = ({ address, question, children }: DeleteButtonProps): ReactNode => {
  const form = useForm({});

  const deleteAfterQuestion = () => {
    if (window.confirm(question)) {
      form.delete(address, { preserveScroll: true });
    }
  };

  return (
    <button type="button" className="quiet" disabled={form.processing} onClick={deleteAfterQuestion}>
      {children}
    </button>
  );
};
