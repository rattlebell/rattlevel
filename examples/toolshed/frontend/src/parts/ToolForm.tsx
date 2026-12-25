import { Form } from '@inertiajs/react';
import type { ReactNode } from 'react';

import type { Tool } from '../types';
import { Field } from './Field';
import { KindOptions } from './KindOptions';

type ToolText = Pick<Tool, 'name' | 'description' | 'kind'>;

type ToolFormProps = { address: string; tool: ToolText; photoLabel: string; children: ReactNode };

export const ToolForm = ({ address, tool, photoLabel, children }: ToolFormProps): ReactNode => {
  return (
    <Form<ToolText & { photo: File }>
      action={address}
      method="post"
      options={{ preserveScroll: true }}
      resetOnSuccess={['photo']}
    >
      {({ errors, processing, progress }) => (
        <>
          <Field label="Name" error={errors.name}>
            {(attributes) => <input {...attributes} name="name" defaultValue={tool.name} required />}
          </Field>
          <Field label="Description" error={errors.description}>
            {(attributes) => (
              <textarea {...attributes} name="description" rows={3} defaultValue={tool.description} />
            )}
          </Field>
          <Field label="Kind of the tool" error={errors.kind}>
            {(attributes) => (
              // React gives a changed default to an input, but not to a select, so another kind makes another select.
              <select key={tool.kind} {...attributes} name="kind" defaultValue={tool.kind}>
                <KindOptions />
              </select>
            )}
          </Field>
          <Field label={`${photoLabel}, a JPEG, PNG, or WebP of up to 5 MB`} error={errors.photo}>
            {(attributes) => (
              <input {...attributes} name="photo" type="file" accept="image/jpeg,image/png,image/webp" />
            )}
          </Field>
          {progress !== null && (
            <progress aria-label="Upload of the photo" max={100} value={progress.percentage ?? 0} />
          )}
          <button disabled={processing}>{children}</button>
        </>
      )}
    </Form>
  );
};
