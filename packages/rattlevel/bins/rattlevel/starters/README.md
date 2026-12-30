# The starters of `rattlevel new`

`rattlevel new` writes a new project out of the layers in this folder. This page is the contract that the command and the
layers are written to.

## The layers

`starters/<layer>/` holds plain files at their paths in a new project. A project is the list of the layers that its
choices name:

| Choice          | Its layers           | With plain styles               | With Tailwind                         |
| --------------- | -------------------- | ------------------------------- | ------------------------------------- |
| every project   | `common`             |                                 |                                       |
| templates alone | `templates`          | `templates_plain`               | `templates_tailwind`                  |
| React           | `inertia`, `react`   | `inertia_plain`, `react_plain`  | `inertia_tailwind`, `react_tailwind`  |
| Vue             | `inertia`, `vue`     | `inertia_plain`, `vue_plain`    | `inertia_tailwind`, `vue_tailwind`    |
| the database    | `sqlite`, `postgres`, or `mysql` |                     |                                       |

A file that differs with Tailwind, such as `package.json` or a stylesheet, stands in the layers of the two last columns
and in no other, so no file holds a condition.

## What each layer gives

- **`common`** gives `.gitignore`, `.env.example`, `src/main.rt` with the settings, the services, the sessions, and the
  commands, `src/migrations.rt`, which lists the migrations, each a module below it, `src/migrations/create_users.rt`,
  and `src/checks.rt`, the test.
- **The frontend** gives `src/site.rt`, `src/pages.rt`, `src/routes.rt`, and `views/`. For React and Vue these stand in
  `inertia`, and `react` and `vue` hold `frontend/` alone, whose entry is `src/main.ts` in both.
  - `src/site.rt` declares `SiteConfig`, a section of `config!`, and `Site` with `open(&SiteConfig)`, whose fault goes
    into a `Box<dyn Error>`, `router()`, and `services()`. Its `TEST_SETTINGS` are the variables that the test starts it
    with, so that it needs no built frontend.
  - `src/pages.rt` declares the handlers. That of `/` gives a document whose title is `app_name` under every frontend.
  - `src/routes.rt` declares `define_routes`, whose routes `src/main.rt` puts behind the sessions.
- **The database** gives `src/database.rt` with `DatabaseConfig`, `open_databases`, and `TEST_SETTINGS`, and its lines
  of `.env.example`.

## The rules of a file

- The one placeholder is `app_name`, which becomes the name of the project. It is a valid name itself, so the files
  compile as they stand.
- Every file is text in UTF-8.
- `.gitignore` and `.env.example` are joined: where several layers of a project have one, their texts stand one behind
  the other. Every other path stands in one layer of a project alone, and `new` fails at a second one.
- No layer holds `rattlebell.json` or `.env`, which `new` writes. Every project depends on `rattlevel`,
  `rattlevel_view`, and the driver of its database, so a frontend needs no line in the manifest.
- `.env` is `.env.example` with a key of its own, which goes into the line `APP_KEY=` of `common`. So that line stays as
  it is, with nothing behind the `=`.
- No layer states the install and the build of its frontend. The next steps that `new` prints begin with them where a
  project holds `frontend/package.json`.

## The rules of a frontend

- **React and Vue show the same pages**, so that somebody can compare them: change a page in `react` and in `vue`.
- **No page has a class.** `elements.css` says how each element looks, and sets every value it relies on, since the base
  of Tailwind resets those of the browser. So a project looks the same with Tailwind and without it, and no page stands
  here twice. There are two of it, each with a look of its own: `templates/public/elements.css` for templates alone, and
  `inertia/frontend/src/elements.css` for React and Vue.
- **A version of a package is the same in every `package.json`**, but for TypeScript, of which `vue-tsc` takes an older
  one. A `package.json` with Tailwind is the plain one with the packages of Tailwind. After a change, run
  `pnpm install --lockfile-only` in its folder.

`scripts/check-new-projects.mjs` holds the last rule, builds and visits a project of each frontend, and adds files to
those with Tailwind while `pnpm dev` runs. The other two rules are yours to hold. Its projects stay in `.new-projects/`
at the root of the repository, to be looked at in a browser.

## How the program takes them in

A pack of bell carries no `.html`, `.css`, or `.json`, and the verified build takes no `include_str!` of such a file. So
the program holds the texts as code: `scripts/write-starters.mjs` writes its module `src/new/starters.rt`, with a
function for each layer. It is committed with the layers, and `scripts/check.sh` fails where it is behind.
