import { Link, router, useForm } from '@inertiajs/react';
import type { ReactNode, SubmitEvent } from 'react';
import { useEffect, useRef, useState } from 'react';

import { buildShedAddress, buildToolAddress, buildToolsAddress } from '../../addresses';
import { useToolChanges } from '../../live';
import { Day } from '../../parts/Day';
import { Field } from '../../parts/Field';
import { Frame } from '../../parts/Frame';
import { findKind, kindLabels, kindOptions } from '../../parts/kinds';
import { PageLinks } from '../../parts/PageLinks';
import { ToolPhoto } from '../../parts/ToolPhoto';
import type { Kind, Pages, ToolCard, ToolFilter } from '../../types';

const TYPING_PAUSE_MS = 250;

const LIST_PROPS = ['tools', 'filter'];

const visitFilteredTools = (address: string, filter: ToolFilter): void => {
  const query = {
    search: filter.search?.trim() || undefined,
    kind: filter.kind ?? undefined,
    free: filter.free ? 'true' : undefined,
  };
  router.get(address, query, { only: LIST_PROPS, preserveState: true, preserveScroll: true, replace: true });
};

const FilterFields = ({ address, filter }: { address: string; filter: ToolFilter }): ReactNode => {
  // What the person chose last, which is ahead of the filter of the page while a visit runs.
  const [chosen, setChosen] = useState(filter);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const applyFilter = (next: ToolFilter, pauseMs: number) => {
    setChosen(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => visitFilteredTools(address, next), pauseMs);
  };

  const applyAtOnce = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    applyFilter(chosen, 0);
  };

  return (
    <form className="filter" role="search" onSubmit={applyAtOnce}>
      <Field label="Search">
        {(attributes) => (
          <input
            {...attributes}
            type="search"
            maxLength={200}
            value={chosen.search ?? ''}
            onChange={(event) => applyFilter({ ...chosen, search: event.target.value }, TYPING_PAUSE_MS)}
          />
        )}
      </Field>
      <Field label="Kind">
        {(attributes) => (
          <select
            {...attributes}
            value={chosen.kind ?? ''}
            onChange={(event) => applyFilter({ ...chosen, kind: findKind(event.target.value) }, 0)}
          >
            <option value="">All kinds</option>
            {kindOptions.map(({ kind, label }) => (
              <option key={kind} value={kind}>
                {label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <label className="choice">
        <input
          type="checkbox"
          checked={chosen.free}
          onChange={(event) => applyFilter({ ...chosen, free: event.target.checked }, 0)}
        />{' '}
        Free now
      </label>
    </form>
  );
};

const NewToolForm = ({ address }: { address: string }): ReactNode => {
  const form = useForm<{ name: string; description: string; kind: Kind; photo: File | null }>({
    name: '',
    description: '',
    kind: 'hand',
    photo: null,
  });

  const addTool = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    form.post(address, { preserveScroll: true });
  };

  return (
    <form onSubmit={addTool}>
      <Field label="Name" error={form.errors.name}>
        {(attributes) => (
          <input
            {...attributes}
            value={form.data.name}
            onChange={(event) => form.setData('name', event.target.value)}
            required
          />
        )}
      </Field>
      <Field label="Description" error={form.errors.description}>
        {(attributes) => (
          <textarea
            {...attributes}
            rows={3}
            value={form.data.description}
            onChange={(event) => form.setData('description', event.target.value)}
          />
        )}
      </Field>
      <Field label="Kind of the tool" error={form.errors.kind}>
        {(attributes) => (
          <select
            {...attributes}
            value={form.data.kind}
            onChange={(event) => form.setData('kind', findKind(event.target.value) ?? form.data.kind)}
          >
            {kindOptions.map(({ kind, label }) => (
              <option key={kind} value={kind}>
                {label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Photo, a JPEG, PNG, or WebP of up to 5 MB" error={form.errors.photo}>
        {(attributes) => (
          <input
            {...attributes}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => form.setData('photo', event.target.files?.[0] ?? null)}
          />
        )}
      </Field>
      {form.progress !== null && (
        <progress aria-label="Upload of the photo" max={100} value={form.progress.percentage ?? 0} />
      )}
      <button disabled={form.processing}>Add the tool</button>
    </form>
  );
};

const ToolItem = ({ shed, tool }: { shed: number; tool: ToolCard }): ReactNode => {
  return (
    <li>
      <ToolPhoto address={tool.photo_url} kind={tool.kind} description="" />
      <Link href={buildToolAddress(shed, tool.id)}>{tool.name}</Link>
      <span className="hint">{kindLabels[tool.kind]}</span>
      {tool.due_on === null ? (
        <span className="free">Free</span>
      ) : (
        <span className="taken">
          Out until <Day date={tool.due_on} />
        </span>
      )}
    </li>
  );
};

const ToolsPage = ({ shed, tools, filter }: Pages['Tools/Index']): ReactNode => {
  const address = buildToolsAddress(shed.id);
  useToolChanges(shed.id, ['tools']);

  return (
    <Frame heading="Tools" above={<Link href={buildShedAddress(shed.id)}>{shed.name}</Link>}>
      {shed.role === 'keeper' && (
        <details>
          <summary>Add a tool</summary>
          <NewToolForm address={address} />
        </details>
      )}
      <FilterFields address={address} filter={filter} />
      <p className="hint" aria-live="polite">
        {tools.total === 1 ? '1 tool' : `${tools.total} tools`}
      </p>
      <ul className="cards">
        {tools.data.map((tool) => (
          <ToolItem key={tool.id} shed={shed.id} tool={tool} />
        ))}
      </ul>
      <PageLinks page={tools} only={LIST_PROPS} />
    </Frame>
  );
};

export default ToolsPage;
