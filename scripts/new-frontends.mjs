// What check-new-projects.mjs holds the frontend of a new project to, beside what it holds every project to.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { expectEnd, waitForConnection } from './programs.mjs';

const tailwindPackages = ['@tailwindcss/vite', 'tailwindcss'];
// The one that checks the types of Vue does not start with the version that React takes.
const packagesOfSeveralVersions = ['typescript'];
// A class that no project has, in a file the check adds: a template, and a source of the frontend.
const addedFiles = [
  { file: 'views/added.html', text: '<p class="mt-[101px]"></p>\n', rule: 'margin-top:101px' },
  { file: 'frontend/src/added.ts', text: "export const added = 'mt-[103px]';\n", rule: 'margin-top:103px' },
];
// What the client of Inertia accepts. Without it the program takes the visitor for no browser, and leads nobody back.
const PAGE_TYPES = 'text/html, application/xhtml+xml';

// With Tailwind a client has its own packages and those of Tailwind, and all else as without it.
const findTailwindFaults = (projects) =>
  projects
    .filter(({ styles }) => styles === 'plain')
    .filter(({ frontend, manifest }) =>
    {
      const isSibling = (project) => project.frontend === frontend && project.styles === 'tailwind';
      const { manifest: styled } = projects.find(isSibling);
      const added = Object.fromEntries(tailwindPackages.map((name) => [name, styled.devDependencies[name]]));
      const due = { ...manifest, name: styled.name, devDependencies: { ...manifest.devDependencies, ...added } };

      return !isDeepStrictEqual(styled, due);
    })
    .map(
      ({ frontend }) =>
        `the package.json of ${frontend} with Tailwind is not the plain one and ${tailwindPackages.join(' and ')}`,
    );

const findVersionFaults = (projects) =>
{
  const uses = projects.flatMap(({ name, manifest: { dependencies = {}, devDependencies = {} } }) =>
    Object.entries({ ...dependencies, ...devDependencies }).map(([used, version]) => ({ name, used, version })),
  );

  return Object.entries(Object.groupBy(uses, ({ used }) => used))
    .filter(([used]) => !packagesOfSeveralVersions.includes(used))
    .filter(([, places]) => new Set(places.map(({ version }) => version)).size > 1)
    .map(([used, places]) =>
    {
      const versions = places.map(({ name, version }) => `${version} in ${name}`);

      return `${used} takes one version in every project, not ${versions.join(', ')}`;
    });
};

// Each project is a choice of the check with its frontend/package.json as its manifest.
export const findManifestFaults = (projects) => [...findTailwindFaults(projects), ...findVersionFaults(projects)];

export const addClasses = (projectFolder) =>
{
  for (const { file, text } of addedFiles)
  {
    writeFileSync(join(projectFolder, file), text);
  }
};

const fetchText = async (url, abortSignal, headers = {}) =>
{
  const response = await fetch(url, { headers, signal: abortSignal });
  const text = await response.text();

  if (!response.ok)
  {
    throw new Error(`${url} answers with ${response.status}`);
  }

  return text;
};

// Sends the form without a name, as the client of Inertia does in a browser, and follows the way back to it.
const sendEmptyForm = async (site, abortSignal) =>
{
  const formUrl = `${site}/greeting`;
  const answer = await fetch(formUrl, {
    method: 'POST',
    redirect: 'manual',
    // By sec-fetch-site the guard against forged forms knows a page of the own site.
    headers: {
      accept: PAGE_TYPES,
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
      'x-inertia': 'true',
      referer: formUrl,
    },
    body: JSON.stringify({ name: '' }),
    signal: abortSignal,
  });
  const cookies = answer.headers.getSetCookie();

  if (cookies.length === 0)
  {
    throw new Error(`the form without a name is answered with ${answer.status} and no session cookie`);
  }

  // Safari drops such a cookie at http://127.0.0.1, and the error of the form with it.
  if (cookies.some((cookie) => /;\s*secure\b/iu.test(cookie)))
  {
    throw new Error(`the session cookie is Secure with APP_ENV=local: ${cookies.join(', ')}`);
  }

  const cookieHeader = cookies.map((cookie) => cookie.split(';')[0]).join('; ');
  const form = await fetchText(formUrl, abortSignal, { accept: PAGE_TYPES, cookie: cookieHeader });

  if (!form.includes('Tell us your name.'))
  {
    throw new Error(`the form does not show the error of an empty name:\n${form}`);
  }
};

// Asks the first page with every file it names, and sends the form of a client.
export const visitFrontend =
  ({ frontend, styles }) =>
  async (program, port, abortSignal) =>
  {
    (await waitForConnection(program, port, abortSignal)).destroy();

    const site = `http://127.0.0.1:${port}`;
    const page = await fetchText(`${site}/`, abortSignal);
    const isClient = frontend !== 'templates';

    if (isClient && !page.includes('"component":"Home"'))
    {
      throw new Error(`the first page is not that of the component Home:\n${page}`);
    }

    const assets = [...page.matchAll(/ (?:src|href)="(\/[^"]+\.(?:css|js))"/gu)].map(([, asset]) => asset);

    for (const extension of isClient ? ['.css', '.js'] : ['.css'])
    {
      if (!assets.some((asset) => asset.endsWith(extension)))
      {
        throw new Error(`the first page names no file ${extension}:\n${page}`);
      }
    }

    const texts = await Promise.all(assets.map((asset) => fetchText(`${site}${asset}`, abortSignal)));

    for (const { file, rule } of styles === 'tailwind' ? addedFiles : [])
    {
      if (!texts.some((text) => text.includes(rule)))
      {
        throw new Error(`no stylesheet of the first page has the class of ${file}`);
      }
    }

    if (isClient)
    {
      await sendEmptyForm(site, abortSignal);
    }

    program.child.kill('SIGTERM');
    await expectEnd(program, 0);
  };
