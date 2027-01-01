// What check-new-projects.mjs holds the frontend of a new project to, beside what it holds every project to.
import { appendFileSync, mkdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';

import { expectEnd, waitForConnection, waitForOutput, waitUntil } from './programs.mjs';

const tailwindPackages = ['@tailwindcss/vite', 'tailwindcss'];
// The one that checks the types of Vue does not start with the version that React takes.
const packagesOfSeveralVersions = ['typescript'];
// A class that no project has, in a file the check adds: a template, and a source of the frontend.
const addedFiles = [
  { file: 'views/added.html', text: '<p class="mt-[101px]"></p>\n', rule: 'margin-top:101px' },
  { file: 'frontend/src/added.ts', text: "export const added = 'mt-[103px]';\n", rule: 'margin-top:103px' },
];
// The same for files that come while somebody works: a template, one in a folder that is new too, and a page.
const laterTemplates = [
  { file: 'views/later.html', text: '<p class="mt-[105px]"></p>\n', rule: 'margin-top:105px' },
  { file: 'views/later/below.html', text: '<p class="mt-[107px]"></p>\n', rule: 'margin-top:107px' },
];
const laterPage = {
  file: 'frontend/src/pages/later.ts',
  text: "export const later = 'mt-[109px]';\n",
  rule: 'margin-top:109px',
};
// An image that the stylesheet of the templates names. Vite writes one below 4 kB into the stylesheet itself. By the
// time of long ago the check sees whether a build wrote it again.
const image = {
  file: 'public/photo.png',
  bytes: Buffer.alloc(9000, 'photo'),
  time: new Date('2001-01-01T00:00:00Z'),
  rule: 'main {\n  background: url("photo.png");\n}\n',
};
// Vite loses a file that comes into a new folder before it watches that folder. 100 ms between the two lost none, and a
// busy machine may take longer.
const NEW_FOLDER_LEAD_MS = 1_000;
// pnpm and Vite start slowly beside the others on a small machine.
const DEV_DEADLINE_MS = 60_000;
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

// The stylesheet of the templates alone stands in the folder that Vite builds into.
const namesImage = ({ frontend, styles }) => frontend === 'templates' && styles === 'tailwind';

// What the check adds to a project before its frontend is built.
export const addFrontendFiles = (choice, projectFolder) =>
{
  for (const { file, text } of addedFiles)
  {
    writeFileSync(join(projectFolder, file), text);
  }

  if (namesImage(choice))
  {
    writeFileSync(join(projectFolder, image.file), image.bytes);
    utimesSync(join(projectFolder, image.file), image.time, image.time);
    appendFileSync(join(projectFolder, 'public/elements.css'), image.rule);
  }
};

const expectImageUntouched = (projectFolder) =>
{
  const path = join(projectFolder, image.file);

  if (!readFileSync(path).equals(image.bytes) || statSync(path).mtimeMs !== image.time.getTime())
  {
    throw new Error(`the build wrote over its source ${image.file}`);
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

// The addresses that a stylesheet names, but for what it holds itself.
export const findNamedUrls = (stylesheet, stylesheetUrl) =>
  [...stylesheet.matchAll(/\burl\(\s*(["']?)(.*?)\1\s*\)/gu)]
    .map(([, , address]) => address)
    .filter((address) => !/^(?:data:|#)/u.test(address))
    .map((address) => new URL(address, stylesheetUrl).href);

// Sends the form without a name, as the client of Inertia does in a browser, and follows the redirect back to it.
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
  const address = answer.headers.get('location');
  const cookies = answer.headers.getSetCookie();

  if (address === null || cookies.length === 0)
  {
    throw new Error(`the form without a name is answered with ${answer.status}, and no redirect with a session cookie`);
  }

  // Safari drops such a cookie at http://127.0.0.1, and the error of the form with it.
  if (cookies.some((cookie) => /;\s*secure\b/iu.test(cookie)))
  {
    throw new Error(`the session cookie is Secure with APP_ENV=local: ${cookies.join(', ')}`);
  }

  const cookieHeader = cookies.map((cookie) => cookie.split(';')[0]).join('; ');
  const form = await fetchText(new URL(address, formUrl), abortSignal, { accept: PAGE_TYPES, cookie: cookieHeader });

  if (!form.includes('Tell us your name.'))
  {
    throw new Error(`the form does not show the error of an empty name:\n${form}`);
  }
};

// Asks the first page with every file it names, and each that its stylesheets name, and sends the form of a client.
export const visitFrontend =
  (choice, projectFolder) =>
  async (program, port, abortSignal) =>
  {
    const { frontend, styles } = choice;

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

    const namedUrls = assets.flatMap((asset, index) =>
      asset.endsWith('.css') ? findNamedUrls(texts[index], `${site}${asset}`) : [],
    );

    await Promise.all(namedUrls.map((url) => fetchText(url, abortSignal)));

    if (namesImage(choice))
    {
      if (namedUrls.length === 0)
      {
        throw new Error(`no stylesheet of the first page names ${image.file}`);
      }

      expectImageUntouched(projectFolder);
    }

    if (isClient)
    {
      await sendEmptyForm(site, abortSignal);
    }

    program.child.kill('SIGTERM');
    await expectEnd(program, 0);
  };

// Adds each file while `pnpm dev` runs, and waits until the stylesheet has its class.
const addLaterFiles = async (program, projectFolder, files, readStylesheet, abortSignal) =>
{
  for (const { file, text, rule } of files)
  {
    const path = join(projectFolder, file);
    const createdFolder = mkdirSync(dirname(path), { recursive: true });

    if (createdFolder !== undefined)
    {
      await sleep(NEW_FOLDER_LEAD_MS, undefined, { signal: abortSignal });
    }

    program.output += `the check adds ${file} and waits for its class\n`;
    writeFileSync(path, text);
    // The server of Vite writes a space that the build leaves out.
    await waitUntil(async () => (await readStylesheet()).replaceAll(': ', ':').includes(rule), abortSignal);
  }
};

// Each waits for a first stylesheet, since a file that is there before it is no new one.
const followTemplates = (projectFolder) => async (program, _port, abortSignal) =>
{
  await waitForOutput(program, 'built in', abortSignal);

  const readStylesheet = () => readFileSync(join(projectFolder, 'public/site.css'), 'utf8');

  await addLaterFiles(program, projectFolder, laterTemplates, readStylesheet, abortSignal);
};

const followClient = (projectFolder) => async (program, port, abortSignal) =>
{
  // A connection tells nothing here: Vite opens the port and closes it again to see that it is free, before it serves.
  await waitForOutput(program, 'ready in', abortSignal);

  const url = `http://127.0.0.1:${port}/build/src/site.css`;
  const readStylesheet = () => fetchText(url, abortSignal, { accept: 'text/css' });

  await readStylesheet();
  await addLaterFiles(program, projectFolder, [...laterTemplates, laterPage], readStylesheet, abortSignal);
};

// The case of `pnpm dev` in a project with Tailwind. That of the templates writes the stylesheet which visitFrontend
// asks for, so the two do not run at once.
export const buildDevCase = ({ name, frontend }, projectFolder) =>
{
  const isClient = frontend !== 'templates';

  return {
    name: `pnpm dev in the project ${name}`,
    path: 'sh',
    programArguments: ['-c', isClient ? 'exec pnpm dev --port "$APP_PORT"' : 'exec pnpm dev'],
    projectFolder: join(projectFolder, 'frontend'),
    // Where pnpm finds itself and its store.
    variables: process.env,
    leadsGroup: true,
    deadlineMs: DEV_DEADLINE_MS,
    judge: isClient ? followClient(projectFolder) : followTemplates(projectFolder),
  };
};
