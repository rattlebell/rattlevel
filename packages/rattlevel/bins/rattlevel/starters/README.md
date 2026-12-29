# The starters of `rattlevel new`

`rattlevel new` writes a new project out of the layers in this folder. This page is the contract that the command and the
layers are written to. Those of React, of Vue, and of Tailwind do not stand yet, so `new` does not offer them.

## The layers

`starters/<layer>/` holds plain files at their paths in a new project. A project is the list of the layers that its
choices name, in this order:

| Choice          | Its layers                                                 |
| --------------- | ---------------------------------------------------------- |
| every project   | `common`                                                   |
| templates alone | `templates`, then `templates_plain` or `templates_tailwind` |
| React           | `inertia`, `react`, then `react_plain` or `react_tailwind` |
| Vue             | `inertia`, `vue`, then `vue_plain` or `vue_tailwind`       |
| the database    | `sqlite`, `postgres`, or `mysql`                           |

A file that differs with Tailwind, such as `package.json`, `vite.config.ts`, a style sheet, or a page with its classes,
stands in the two last layers of its frontend and in no other, so no file holds a condition.

## What each layer gives

- **`common`** gives `.gitignore`, `.env.example`, `src/main.rt` with the settings, the services, and the commands,
  `src/routes.rt`, `src/migrations.rt`, which lists the migrations, each a module below it,
  `src/migrations/create_users.rt`, and `src/checks.rt`, the test.
- **The frontend** gives `src/site.rt`, `src/pages.rt`, and `views/`. For React and Vue these stand in `inertia`, and
  `react` and `vue` hold `frontend/` alone, whose entry is `src/main.ts` in both.
  - `src/site.rt` declares `SiteConfig`, a section of `config!`, and `Site` with `open(&SiteConfig)`, whose fault is a
    `std::error::Error`, `router()`, and `services()`. Its `TEST_SETTINGS` are the variables that the test starts it
    with, so that it needs no built frontend.
  - `src/pages.rt` declares `show_home`, the handler of `/`. Its document holds `<title>app_name</title>` under every
    frontend.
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
- No layer states the install and the build of its frontend. The next steps that `new` prints are to begin with them
  where a project holds `frontend/package.json`, which comes with the first such layer.

## How the program takes them in

A pack of bell carries no `.html`, `.css`, or `.json`, and the verified build takes no `include_str!` of such a file. So
the program holds the texts as code: `scripts/write-starters.mjs` writes its module `src/new/starters.rt`, with a
constant for each layer. It is committed with the layers, and `scripts/check.sh` fails where it is behind.
