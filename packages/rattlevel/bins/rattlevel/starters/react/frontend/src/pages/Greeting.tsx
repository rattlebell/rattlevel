import { Form } from '@inertiajs/react';
import type { ReactNode } from 'react';

const Greeting = (): ReactNode => {
  return (
    <>
      <h1>A greeting</h1>
      <Form<{ name: string }> action="/greeting" method="post">
        {({ errors, processing }) => (
          <>
            <label htmlFor="name">Your name</label>
            <input
              id="name"
              name="name"
              aria-invalid={errors.name !== undefined}
              aria-describedby={errors.name === undefined ? undefined : 'name-error'}
            />
            {errors.name !== undefined && (
              <p id="name-error" role="alert">
                {errors.name}
              </p>
            )}
            <p>
              <button disabled={processing}>Greet</button>
            </p>
          </>
        )}
      </Form>
    </>
  );
};

export default Greeting;
