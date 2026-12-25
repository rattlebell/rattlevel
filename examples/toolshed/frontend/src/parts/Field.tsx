import type { ReactNode } from 'react';
import { useId } from 'react';

type InputAttributes = { id: string; 'aria-invalid': boolean; 'aria-describedby': string | undefined };

type FieldProps = {
  label: string;
  error?: string;
  // Draws the input, which takes the attributes that tie it to its label and its error.
  children: (attributes: InputAttributes) => ReactNode;
};

export const Field = ({ label, error, children }: FieldProps): ReactNode => {
  const id = useId();
  const errorId = `${id}-error`;
  const hasError = error !== undefined;

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({ id: id, 'aria-invalid': hasError, 'aria-describedby': hasError ? errorId : undefined })}
      {hasError && (
        <p id={errorId} className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
};
