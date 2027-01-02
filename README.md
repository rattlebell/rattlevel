# rattlevel

A web framework for the language Rattle, as a set of packages on [rattlebell.com](https://rattlebell.com). Its model is
[Laravel for Rust](https://laravel.com/rust/docs), rebuilt in the terms of Rattle: what an attribute declares there is
a trait, a builder, or a `macro_rules` macro here, and an application registers everything in one place, since nothing
finds it by itself. It is no port, and it comes from neither Laravel nor its authors.

Each folder of `packages/` is one package, published under the scope `rattlebell` as `@rattlebell/<folder>`; its crate
name is `rattlebell__<folder>`. They build on the packages of
[`fundamentals`](https://github.com/rattlebell/fundamentals), which do no IO, and of
[`io`](https://github.com/rattlebell/io), such as its HTTP server.

## The packages

An application installs one package, [`rattlevel`](packages/rattlevel/README.md), which gives on what the core packages
hold, sorted by task, with one prelude. Its README is the way in: it builds an application from the first route to the
first test. Behind it stand six packages, released together under one version:

| Core package                                                  | What it holds                                                     |
| ------------------------------------------------------------- | ----------------------------------------------------------------- |
| [`rattlevel_http`](packages/rattlevel_http/README.md)         | routing, middleware, validation, responses                        |
| [`rattlevel_app`](packages/rattlevel_app/README.md)           | application, configuration, services, log, cache, events, console |
| [`rattlevel_query`](packages/rattlevel_query/README.md)       | statements and schema for each dialect                            |
| [`rattlevel_database`](packages/rattlevel_database/README.md) | connections, transactions, migrations, models                     |
| [`rattlevel_auth`](packages/rattlevel_auth/README.md)         | session, CSRF, authentication, authorization, hashing, encryption |
| [`rattlevel_queue`](packages/rattlevel_queue/README.md)       | jobs, schedule, workflows                                         |

What an application can do without is a package of its own, which it adds:

| Package                                                       | What it adds                    |
| ------------------------------------------------------------- | ------------------------------- |
| [`rattlevel_postgres`](packages/rattlevel_postgres/README.md) | the driver of PostgreSQL        |
| [`rattlevel_mysql`](packages/rattlevel_mysql/README.md)       | the driver of MySQL and MariaDB |
| [`rattlevel_sqlite`](packages/rattlevel_sqlite/README.md)     | the driver of SQLite            |
| [`rattlevel_redis`](packages/rattlevel_redis/README.md)       | Redis and Valkey                |
| [`rattlevel_mail`](packages/rattlevel_mail/README.md)         | mail                            |
| [`rattlevel_view`](packages/rattlevel_view/README.md)         | views, Vite, Inertia            |
| [`rattlevel_broadcast`](packages/rattlevel_broadcast/README.md) | broadcasts                    |

bell has no features, so everything a package depends on is compiled and proven by everyone who installs it. That is why
a core package takes no driver and nothing that only some applications need. The cut is complete: no further package is
added.

## State

- **Every package stands, and none is complete.** Those that ["The packages"](#the-packages) lists do not yet hold all
  that their row names: the README of each says what it holds today.
  [`examples/toolshed`](examples/toolshed/README.md) is an application that uses all of them but the driver of SQLite,
  and one command starts it. [`examples/tour`](examples/tour/src/main.rt) is the application of the README of
  `rattlevel`. It keeps its rows in a file of SQLite, so `examples/tour/dev.sh` starts it with no server beside it.
  [`examples/hello`](examples/hello/src/main.rt) is the smallest one over the core packages themselves, and
  [`examples/notes`](examples/notes/src/main.rt) one with a frontend in React.
- **Contracts and proofs come package by package, and function by function.** The README of a package that states
  contracts says under "What is proven" what holds of which function. No theorem covers what any other function
  returns, also where `bell check`, the verified build of bell, accepts the package, and the README of each package says
  what that means for a caller today.
- **Versions start at 0.1.0.** Under 0.x a minor version may break the API.

## Using a version early

bell holds a new version back twice. Your project waives each hold in its root manifest, the `rattlebell.json` you
run `bell install` in.

**Until it is 72 hours old.** To take these packages at once, add this line:

```json
"minimumReleaseAgeExclude": ["rattlebell__*"]
```

**Until the platform accepted it.** rattlebell.com proves each published version itself, with the compiler releases of
the Rattle Foundation. bell installs a version only once the platform accepted it with the release your project pins
under `rattle`, or with the newest one where it pins none. To take a version the platform has not answered for, add the
package with `--unsafe`, which lists it in `unsafeDependencies`:

```sh
bell add @rattlebell/<name> --unsafe
```

A package it requires that the platform has not accepted needs an entry of its own; the error of the install names the
command. [Platform checks](https://rattlebell.com/docs/platform-checks) says what the platform checks and what an
install takes.

The test program and the examples of this repository take every package by path, which names no version of the registry,
so neither hold applies to it there. The proof of a package as it is published takes the others from the registry, where
both holds apply, and only the one for the age is waived. The header of `scripts/lay-out-package.mjs` says when that
proof takes them by path too. What a package takes from elsewhere is held in every build, which rule 9 of
[CONTRIBUTING.md](CONTRIBUTING.md) answers.

## Layout

| Path                              | What it holds                                                                          |
| --------------------------------- | -------------------------------------------------------------------------------------- |
| `packages/<name>`                 | a package: manifest, `LICENSE`, `README.md`, `CHANGELOG.md`, `src/`, `proofs/Lib.antt` |
| `packages/<name>/specs`           | what the contracts of the package say, in a package that states any                    |
| `packages/<name>/lemmas`          | laws of its specs, of which `Laws.antt` is for the proofs of other packages            |
| `packages/<name>/proofs`          | the default tactic of the package, and the proofs of its contracts                     |
| `packages/<name>/bins/<program>`  | a program that the package brings, and `bell run <program>` starts                     |
| `tests`                           | `rattlevel_tests`, the one private test program of every package                       |
| `tests/src/<name>.rt`             | the checks of one package, with a submodule per part of it in `tests/src/<name>/`      |
| `tests/src/<part>_of_<name>.rt`   | a part of these checks that the verified build can prove apart from the others         |
| `tests/refused/<name>`            | programs the compiler has to refuse, for what the types of a package keep out          |
| `tests/made`                      | the test of what the command `make` writes, one part of each kind                      |
| `examples/<name>`                 | a private program that shows the packages at work, and checks itself                   |
| `proofs/Lib.antt`                 | the default tactic of the verified build, copied into each package without contracts   |
| `scripts/check.sh`                | the check that builds and tests, the same on a machine and in CI                       |
| `scripts/run-program.sh`          | the part of that check which builds a program and runs it, such as each example        |
| `scripts/check-make.mjs`          | the part of that check which makes a part of each kind in a copy of `examples/tour`    |
| `scripts/check-refused.mjs`       | the part of that check which builds the programs of `tests/refused`                    |
| `scripts/check-databases.sh`      | the statements, the drivers, and migrations on real databases, also in CI              |
| `scripts/check-redis.sh`          | the tests of `rattlevel_redis` and `toolshed` that need a server, also in CI           |
| `scripts/servers.sh`              | how these two get their servers: those of CI, or containers they start themselves      |
| `scripts/check-verified-build.sh` | the verified build of the packages, the tests, and the programs, also in CI            |
| `scripts/lay-out-package.mjs`     | the part of that check which makes a program of a package as rattlebell.com gets it    |
| `scripts/list-packages-to-prove.mjs` | which packages a run of CI proves so                                                |
| `scripts/check-modules.mjs`       | the check of the dialect, of `unsafe`, and of circles in the modules, with its test    |
| `scripts/check-proofs.mjs`        | the check of the specs, lemmas, and proofs of the packages by their text, with its test |
| `scripts/check-given-on.mjs`      | the check that `rattlevel` gives on what the core packages show, with its test         |
| `scripts/check-readme-code.mjs`   | the check that a source holds the Rust and the HTML in the README of `rattlevel`, with its test |
| `scripts/check-growing-enums.mjs` | the check that a public enum can get a case or is closed on purpose, with its test     |
| `scripts/root-check.mjs`          | what the `.mjs` scripts share: arguments, the root, its files, bell, and the faults    |
| `scripts/check-processes.mjs`     | the check of a process: its start, its end by a signal, and two at once on a file of SQLite |
| `scripts/drive-pusher.mjs`        | the part of that check which visits an application with the published Pusher clients   |
| `scripts/check-new-projects.mjs`  | the check of `rattlevel new`: a project of each choice, built, tested, and asked       |
| `scripts/make-database-projects.mjs` | the part of `scripts/check-databases.sh` which makes a new project for each server  |
| `scripts/new-projects.mjs`        | how these two make their projects, with its test                                       |
| `scripts/new-frontends.mjs`       | what the check of `rattlevel new` holds the frontend of a project to, with its test    |
| `scripts/check-tour.mjs`          | the check that `examples/tour` is a new project and what the README of `rattlevel` adds, with its test |
| `scripts/programs.mjs`            | how the checks of processes and of new projects start a program and judge its end      |
| `scripts/write-starters.mjs`      | writes the starters of `rattlevel new` and the versions it names into its program, with its test |
| `scripts/shared.sh`               | what the shell scripts share, such as how one fails and how it finds the pinned bell   |
| `scripts/release`                 | the changelog and the title check of a pull request, with their tests                  |
| `package.json`                    | pins the bell that builds, proves, and publishes, and the clients of the broadcasts    |
| `.tool-versions`                  | pins Node.js and pnpm                                                                  |

`tests/rattlebell.json` pins the compiler of the whole repository under `rattle`, a release of the Rattle Foundation,
and `tests/rattlebell.lock` its integrity. To renew the pin, run `bell toolchain install <release>` and then
`bell install` in `tests/`, and the same in each example. The install moves each package of the registry to a version
that is proved with the new release.

## Checking it on your machine

You need Node.js and pnpm in the versions of `.tool-versions`. On x86-64 Linux, whose processor needs AVX2, the compiler
and the programs run on the machine itself, the compiler in Docker where bell finds no Python it can use. On another
machine, such as a Mac, both run in Docker.
[Where the compiler runs](https://rattlebell.com/docs/building#where-the-compiler-runs) names the versions of Python.
bell fetches the compiler that the lock names with the first build.

```sh
pnpm install --frozen-lockfile
pnpm run check
```

`pnpm-lock.yaml` holds the integrity of what `package.json` pins.

`pnpm run check` is `scripts/check.sh`, whose steps say what it holds. The tests are one program, so that the verified
build below proves the packages in a program that calls them. The first failed assertion ends it, and it opens sockets
on the loopback interface alone. On another machine than x86-64 Linux, the check names the scripts it leaves out, and
CI runs them.

SQLite needs no server, so its driver passes the tests of every driver here, and with them the statements, migrations,
models, and jobs of the other packages.

A change of `rattlevel_query`, `rattlevel_database`, `rattlevel_postgres`, or `rattlevel_mysql` takes a second check,
since SQL that looks right can still be refused by a database, and the driver of a server shows there alone what it
does. So does one of what `rattlevel new` writes for a database:

```sh
scripts/check-databases.sh
```

It needs Docker on every machine, for the servers, and on the PATH a `sqlite3` of a version the
[package](packages/rattlevel_query/README.md) builds for. Its header says what it runs.

A change of `rattlevel_redis` takes one too, and so does one of what `rattlevel_app`, `rattlevel_auth`, or
`rattlevel_queue` promises of a store or a relay, or of how `rattlevel_broadcast` uses one, since the same tests hold
those in memory and those on a server:

```sh
scripts/check-redis.sh
```

It needs Docker on every machine too.

The verified build is the last check. This proves every package, and the tests of `rattlevel_http` with them:

```sh
scripts/check-verified-build.sh tests rattlevel_http
```

In the place of the name it takes several, or a share of all tests, such as `1/9`.
`scripts/check-verified-build.sh programs examples/hello` proves an example, and a program of a package in the same way.
The header of the script says more. It needs what a build needs, and the proof kit of the compiler, which bell fetches
with the first proof: the two take 3.3 GB of disk, once for all programs. A proof of the test program with the tests of
one package takes 40 to 60 minutes on four cores, and some 30 GB beside them while it runs. On a full disk it ends
undecided, which says nothing about the package. A machine with 16 GB of memory has enough for a share of CI. Where GNU
time is installed, the script prints the seconds and the memory each program took, as in the log of CI. The run of CI on
your pull request gives the verdict on every share.

`GITHUB_REF_TYPE=tag scripts/check-verified-build.sh packages rattlevel_sqlite` proves a package the way rattlebell.com
proves a published version, from the registry alone, which shows before a release what the platform would refuse.
Without the variable it can take the other packages of this repository by path, as the header of
`scripts/lay-out-package.mjs` says.

## Releasing a package

1. On a branch from a freshly fetched `origin/main`, set the version of the release in
   `packages/<name>/rattlebell.json` and run `node scripts/write-changelog.mjs <name>`. It writes the section of that
   version into `packages/<name>/CHANGELOG.md` (see "The title of a pull request" in CONTRIBUTING.md). A new package
   already holds both: its first version, and the section of it with the one line
   `- add the package rattlebell__<name>`, which came with the pull request that added it. Run the script all the same
   before its first release: where another pull request of the package merged since, it prints the line to put in the
   place of that one.
2. Merge the branch to `main` through a pull request titled `release(<name>): <version>`. A first release that changed
   nothing needs none.
3. Wait for the run of CI on `main` for that merge to pass. It also proves the package as it is published, in the job
   `verified-build (package <name>)`, though with the packages of this repository by path in the cases that the header
   of `scripts/lay-out-package.mjs` names. Then tag the merge, not the tip of the branch, with `<name>-v<version>`, such
   as `rattlevel_http-v0.1.0`, and push the tag.
4. `.github/workflows/publish.yml` checks the tag with `scripts/check-tag.sh`, which refuses a version without its
   section in the changelog and one whose changelog leaves out a pull request of the package that the tag holds. Then it
   proves the package from the registry alone, as rattlebell.com will, which takes from a quarter of an hour to over an
   hour. For the rest it takes the verdict of the run on `main`. For a tag on a commit whose run on `main` has not
   passed, or is still at work, it runs the whole check of CI itself, about an hour. Then, in the environment `release`,
   it runs `bell publish` in the package folder. No token is stored: bell publishes through the trusted publisher of the
   package.

A version that rattlebell.com refuses stays refused, so nothing is published without that proof. It takes only versions
the platform has accepted. So a package gets its tag after the platform has accepted the packages it depends on. A tag
that came too early fails within minutes, with what bell says of the missing version: run its failed jobs again on
GitHub once that version is accepted. Push one release tag at a time and wait for its run to end: of the runs that wait
behind a running publish, GitHub keeps only the newest and cancels the others.

The core packages share one version, so a release takes all of them at once, and `rattlevel`, which depends on each of
them, with them. One branch takes the first step for each, and raises the range by which each requires another, since
`^0.1.0` does not take a `0.2.0`. It merges through one pull request, `release(rattlevel): <version>`, and each package
gets its tag on that merge. A package among them that had no release yet has one section alone in its changelog: write
the new version into the heading of that section before the script runs, so that its first release still says that the
package was added.

Where no core package changed, `rattlevel` takes a patch version alone, such as `0.1.1` beside core packages at `0.1.0`,
and no range between the packages changes. The next version that all of them share is then above that one.

`rattlevel new` writes the ranges of `rattlevel_view` and of the drivers into a project, and the pin of the compiler, and
`scripts/check.sh` fails until `node scripts/write-starters.mjs` followed their manifests. So a new minor version of one
of them, or another compiler, reaches a new project with a release of `rattlevel` alone, whose tag comes behind theirs.
The range of `rattlevel` itself starts at the version that writes the project, so run the script with each new version
of it too.

## What the owner sets up

In this order, and both before the first release tag:

1. On GitHub, once for the repository: the environment `release`, guarded by a required reviewer. GitHub creates an
   environment that a workflow names and the repository lacks, and gives it no reviewer. So without this step a release
   tag does not fail: it publishes with nobody asked, once the second step is done.
2. On rattlebell.com, once per package: a trusted publisher of the package that names the repository
   `rattlebell/rattlevel`, the workflow `publish.yml`, and the environment `release`. Until it stands, a release tag
   fails at the publish.

## License

Apache License 2.0, see [LICENSE](LICENSE). Each package carries its own copy.
