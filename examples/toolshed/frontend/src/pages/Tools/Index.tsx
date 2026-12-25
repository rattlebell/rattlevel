import { Link, router } from '@inertiajs/react';
import type { ReactNode, SubmitEvent } from 'react';
import { useEffect, useRef, useState } from 'react';

import { buildShedAddress, buildToolAddress, buildToolsAddress } from '../../addresses';
import { useToolChanges } from '../../live';
import { Day } from '../../parts/Day';
import { Field } from '../../parts/Field';
import { Frame } from '../../parts/Frame';
import { KindOptions } from '../../parts/KindOptions';
import { findKind, kindLabels } from '../../parts/kinds';
import { PageLinks } from '../../parts/PageLinks';
import { ToolForm } from '../../parts/ToolForm';
import { ToolPhoto } from '../../parts/ToolPhoto';
import type { Pages, ToolCard, ToolFilter } from '../../types';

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
            <KindOptions />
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
          <ToolForm address={address} tool={{ name: '', description: '', kind: 'hand' }} photoLabel="Photo">
            Add the tool
          </ToolForm>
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
