# toolshed

Neighbours share a shed of tools: who has which, and until when. It is the example that uses the whole framework, from
the first migration to the page that changes by itself.

## What you do first

1. Have Docker, Node.js, and pnpm on the PATH. Nothing else has to be there, no database either.
2. Run `examples/toolshed/dev.sh`. The first start takes a few minutes, a later one seconds. Ctrl+C ends it.
3. Open <http://127.0.0.1:8000>, sign up with any address, and open a shed.
4. Add a tool with a photo, and borrow it.
5. Invite an address in the shed. The mail stands in the terminal, since no mail leaves this machine.
6. Open the link of the mail in a private window, sign up with the invited address, and join the shed.
7. Put both windows side by side, and give the tool back in one: the other shows it without a reload.
8. For a shed with 30 tools, take "You forgot your password?" for `omar.hansen.1@example.com`, who keeps one.
9. Read `src/main.rt`, which joins everything, then `src/loans.rt`, the smallest slice with all that a slice has.
10. Change a file of `frontend/src` and watch the page, or one of `src` and start again.

## Where what stands

A folder holds each slice of the application with its rows, its migrations, its pages, its jobs, and its checks. A slice
names those before it alone: `accounts`, `sheds`, `tools`, `loans`, and `shelf`.

| What                                             | Where                                       | By which package            |
| ------------------------------------------------ | ------------------------------------------- | --------------------------- |
| signing up, in, and out                          | `src/accounts/entry.rt`                     | `rattlevel`                 |
| a new password by a mail                         | `src/accounts/reset.rt`                     | `rattlevel`, `_mail`        |
| who may see and change a shed                    | `src/sheds/member.rt`                       | `rattlevel`                 |
| an invitation that reminds and ends by itself    | `src/sheds/invitations.rt`                  | `rattlevel`, `_mail`        |
| a form with a photo, and the photo behind a gate | `src/tools/adding.rt`, `photos.rt`          | `rattlevel`                 |
| a change that may bring another photo            | `src/tools/changing.rt`                     | `rattlevel`                 |
| a tool that two want at once                     | `src/loans/lending.rt`                      | `rattlevel`                 |
| a mail by a job, and one of each morning         | `src/loans/mails.rt`                        | `rattlevel`, `_mail`        |
| a list with search, filters, and pages           | `src/shelf/pages.rt`                        | `rattlevel`                 |
| pages from templates                             | `views`                                     | `_view`                     |
| pages in React                                   | `frontend/src/pages`                        | `_view` with Inertia        |
| changes that reach open pages                    | `src/live.rt`, `frontend/src/live.ts`       | `_broadcast`                |
| the database, by one variable                    | `src/config.rt`                             | `_postgres`, `_mysql`       |
| what several processes share                     | `src/stores.rt`, `src/live.rt`              | `_redis`                    |

`_mail` is short for `rattlevel_mail`, and so are the others.

## The settings

`dev.sh` writes them into `.env` at the first start. In production they are variables of the process, and the start
names each that is missing or wrong.

| Variable                                                          | What it says                                                    |
| ----------------------------------------------------------------- | --------------------------------------------------------------- |
| `APP_ENV`                                                         | `local` on your machine. Not set, it is production              |
| `APP_KEY`                                                         | the key of signed links and tokens. `make-key` draws one        |
| `APP_URL`                                                         | where people reach the site, for the links in mails             |
| `APP_ADDRESS`                                                     | the address the server listens at                               |
| `APP_PHOTOS`                                                      | the folder of the photos. Not set, it is `photos`               |
| `APP_VITE`                                                        | the server of Vite. Not set, the built frontend is taken        |
| `APP_WORKS`                                                       | `false` leaves jobs and schedule to others. Needs a `REDIS_URL` |
| `TRUSTED_PROXIES`                                                 | the networks of the proxies in front, such as `10.0.0.0/8`      |
| `DATABASE_URL`                                                    | `postgres://…`, `mysql://…`, or `mariadb://…`                   |
| `REDIS_URL`                                                       | what several processes share. Not set, there is one process     |
| `MAIL_FROM`, `MAIL_MAILER`                                        | the sender, and the mailer, which production needs              |
| `BROADCAST_APP_ID`, `BROADCAST_APP_KEY`, `BROADCAST_APP_SECRET`   | the names and the secret by which a page opens its socket       |
| `BROADCAST_ORIGINS`                                               | the sites whose pages may open it                               |

The READMEs of [`rattlevel_redis`](../../packages/rattlevel_redis/README.md),
[`rattlevel_mail`](../../packages/rattlevel_mail/README.md), and
[`rattlevel_broadcast`](../../packages/rattlevel_broadcast/README.md) list the others of their sections.

**No variable sets a time zone.** Today, the last day of a loan, and 08:00, when the reminders of the morning go out,
are by the clock of UTC.

**MySQL in the place of PostgreSQL.** `.env` holds a second `DATABASE_URL` as a comment. Swap the two and start `dev.sh`
again: it makes a container for that server beside the first, which it stops where it still runs, since both take the
port 8000. Each keeps its rows for a swap back. Nothing else of the application knows which one it is. There is no such
choice of SQLite: the application locks rows with `for update`, and SQLite has no lock on a row.
[`examples/tour`](../tour/src/main.rt) is the example that keeps its rows there.

## Commands

`examples/toolshed/dev.sh <command>` runs one, also beside a server at work: `migrate:status`, `schedule:list`,
`workflow:list`, `queue:failed`, and so on. `help` lists them all. A command starts the database where it does not run,
and leaves it running: `docker stop toolshed-dev-postgres` ends it, or `toolshed-dev-mysql` for MySQL.

## In production

Build both parts, and start the program in this folder, where it finds `views` and `frontend/dist`:

```sh
pnpm --dir frontend install --frozen-lockfile
pnpm --dir frontend run build
../../node_modules/.bin/bell build
.rattlebell/build/toolshed migrate
.rattlebell/build/toolshed
```

It speaks plain HTTP, so it stands behind a proxy that speaks TLS: outside of `local` a browser keeps its cookies for
`https` alone. Name that proxy in `TRUSTED_PROXIES`, or all people count as one where a limit tells them apart by their
address.

**One process** needs nothing but the database. Sessions, limits, and locks stand in its memory, so everybody signs in
again after a restart, and the jobs stand in the database, so none is lost.

**Several processes** need a `REDIS_URL`. By it they share the sessions, the limits, and the locks, and a change in one
reaches the pages that are open at another. That Redis has the `maxmemory-policy` `noeviction`, or the start refuses it.
The folder of the photos has to be one they all see. Jobs can then have processes of their own: `APP_WORKS=false` for
the servers, and `queue:work` and `schedule:work` beside them. Without a `REDIS_URL` the start refuses that `false`,
since a link for a new password that a job sends would lead nowhere at the server.

## The checks

`scripts/run-program.sh examples/toolshed test` builds the program and runs its checks without a socket and without a
server. With `TEST_DATABASE_URL` they go through a real database too, which they empty first, and with `TEST_REDIS_URL`
beside it through several processes on one Redis. `scripts/check-databases.sh` and `scripts/check-redis.sh` do so on
every server that CI has.
