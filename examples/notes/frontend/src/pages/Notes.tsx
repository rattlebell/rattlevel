import { Deferred, router, useForm } from '@inertiajs/react';
import type { ReactNode, SubmitEvent } from 'react';
import { useEffect, useState } from 'react';

type Note = { number: number; text: string };
type Summary = { notes: number; words: number };

type NotesProps = {
  notes: Note[];
  search: string;
  /** Deferred, so the first page comes without it. */
  summary?: Summary;
};

const NoteForm = (): ReactNode => {
  const form = useForm({ text: '' });
  const error = form.errors.text;

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    form.post('/notes', { preserveScroll: true, onSuccess: () => form.reset() });
  };

  return (
    <form onSubmit={submit}>
      <label htmlFor="text">New note</label>
      <input
        id="text"
        value={form.data.text}
        onChange={(event) => form.setData('text', event.target.value)}
        aria-invalid={error !== undefined}
        aria-describedby={error === undefined ? undefined : 'text-error'}
      />{' '}
      <button disabled={form.processing}>Add</button>
      {error !== undefined && (
        <p id="text-error" className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
};

const SearchField = ({ search }: { search: string }): ReactNode => {
  const [text, setText] = useState(search);

  // After a note was added or deleted the program shows all notes again, and the field is empty with it.
  useEffect(() => setText(search), [search]);

  // Not `router.reload`, whose requests run beside each other: a visit ends the one before, so no older answer wins.
  const find = (typedText: string) => {
    const options = { only: ['notes', 'search'], preserveState: true, preserveScroll: true, replace: true };
    setText(typedText);
    router.get('/notes', { search: typedText }, options);
  };

  return (
    <p>
      <label htmlFor="search">Search</label>
      <input id="search" type="search" value={text} onChange={(event) => find(event.target.value)} />
    </p>
  );
};

const Notes = ({ notes, search, summary }: NotesProps): ReactNode => {
  return (
    <main>
      <h1>Notes</h1>
      <Deferred data="summary" fallback={<p>Counting…</p>}>
        <p>
          Notes: {summary?.notes}, words: {summary?.words}
        </p>
      </Deferred>
      <NoteForm />
      <SearchField search={search} />
      {notes.length === 0 && <p>No notes found.</p>}
      <ul>
        {notes.map((note) => (
          <li key={note.number}>
            {note.text}{' '}
            <button
              type="button"
              aria-label={`Delete: ${note.text}`}
              onClick={() => router.delete(`/notes/${note.number}`, { preserveScroll: true })}
            >
              Delete
            </button>
          </li>
        ))}
      </ul>
      <a href="/">Home</a>
    </main>
  );
};

export default Notes;
