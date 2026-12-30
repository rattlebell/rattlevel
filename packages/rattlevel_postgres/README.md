# @rattlebell/rattlevel_postgres

PostgreSQL for the web framework rattlevel: the driver that [`rattlevel_database`][rattlevel_database] opens its
connections with, and its configuration from the variables of an application. The connections are those of the client
[`postgres_async`][postgres_async], which stays in reach for what only PostgreSQL can.

Its public functions state no contract so far and are partial, so a `#[total]` caller cannot call them yet. "What is
proven" says what holds inside. Under 0.x a minor version may break the API.

## Example

`bell add @rattlebell/rattlevel_postgres` adds it. What opens its connections is declared by `connector!` of
[`rattlevel_app`][rattlevel_app], whose README says more of it:

```rust
#![dialect(Rust)]

use rattlebell__rattlevel_app::{
    config, connector, sockets, Application, Env, FromEnv, Handle, Log, ServerAddress, Service, Services,
};
use rattlebell__rattlevel_database::{Database, DatabaseSettings, Databases};
use rattlebell__rattlevel_http::{Path, Result, Router, Routes};
use rattlebell__rattlevel_postgres::PostgresConfig;
use rattlebell__rattlevel_query::{col, table};

sockets!(Listening, Stream);
connector!(Connecting, Stream);

config! {
    pub struct AppConfig {
        pub address: ServerAddress,
        pub database: PostgresConfig,
    }
}

async fn show_title(Service(database): Service<Database>, Path(id): Path<i64>) -> Result<String> {
    let title = table("books").filter(col("id").eq(id)).select(["title"]);
    Ok(database.one::<(String,)>(&title).await?.0)
}

fn define_routes(routes: &mut Routes) {
    routes.get("/books/{id}", show_title);
}

async fn open_databases(config: PostgresConfig, handle: Handle, log: Log) -> Result<Databases> {
    Ok(Databases::open(&handle, &log, DatabaseSettings::new(config.connection(&handle, Connecting)))?)
}

fn build_application(config: &AppConfig) -> Application {
    let services = Services::new().value(config.database.clone()).single(open_databases);
    Application::new(Router::new().routes(define_routes))
        .services(services.scoped(Database::for_request))
        .on_stop(Databases::close)
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let config = AppConfig::from_env(&Env::load()?)?;
    build_application(&config).run::<Listening>(config.address.socket())?;
    Ok(())
}
```

## Configuration

`PostgresConfig` is a section of `config!` and reads the variables of `DATABASE`. For a second database,
`PostgresConfig::from_env(&env.prefixed("REPORTS"))` reads the same ones behind that prefix, `REPORTS_DATABASE_URL` and
so on. The server is said by a URL or by its parts:

| Variable | What it says |
| --- | --- |
| `DATABASE_URL` | the server and the login, `postgresql://shop:…@db.example.com:5432/orders` |
| `DATABASE_HOST`, `_USER`, `_NAME` | the same by its parts: the server, the user, and the database |
| `DATABASE_PORT` | the port beside them, 5432 unless it is set |
| `DATABASE_PASSWORD` | the password, also beside a URL that has none |
| `DATABASE_READ_HOSTS` | servers that are only read, `db-2,db-3:5433,[::1]:5432`, else at the port of the first one |
| `DATABASE_TLS` | `require` or `disable`, see "TLS" |
| `DATABASE_TLS_ROOTS` | a PEM file with the authorities to trust, in place of those of the system |
| `DATABASE_APPLICATION_NAME` | the name of the application in `pg_stat_activity` and in the log of the server |
| `DATABASE_SEARCH_PATH` | the schemas in which a name is looked up, `shop, public` |
| `DATABASE_TIME_ZONE` | the time zone of the sessions, UTC unless it is set |
| `DATABASE_PREPARED_STATEMENTS` | how many statements a connection keeps, 100 unless it is set, see "PgBouncer" |
| `DATABASE_POOL_CONNECTIONS` | the most connections to each server at one time, 10 unless it is set |

- **The other limits of the pool** are `DATABASE_POOL_IDLE`, `_POOL_WAIT`, `_POOL_LIFE`, and `_POOL_IDLE_TIME`, as
  `read_limits` of `rattlevel_database` says. A URL takes the parameters of `postgres_async`.
- **Every fault comes at once, by its key and never with its value**, as those of `config!` do. Where nothing is said of
  a server, the one fault is the missing `DATABASE_URL`.
- **A variable that says what the URL says too is a fault**, also where both say the same, since nobody who reads the
  two could tell which one counts. So is `DATABASE_TLS_ROOTS` beside a `sslrootcert`, that of the system too.
- **The time zone, the search path, and the name of the application in the `options` of a URL are a fault**, since each
  has a variable, by which a session goes back to it. Other settings can stand there, such as
  `options=-c%20statement_timeout%3D5s`.
- The connection is over TCP alone, so the folder of a Unix socket is no host.
- Without variables, `PostgresConfig::new` takes a `Config` of `postgres_async`, and `reader` and `limits` add the rest.
- `PostgresConfig` holds the password, so it has no `Debug` and no comparison.

A session keeps its settings for good: what a use of the connection sets is gone with it, and the time zone, the search
path, and the name of the application are again those of the configuration.

## TLS

**A server on another machine needs TLS, unless `DATABASE_TLS=disable` or `sslmode=disable` says otherwise.** The
default of PostgreSQL itself, `prefer`, takes a connection in the clear where TLS fails, and `allow` tries that one
first, so whoever stands on the way decides about it. Here both count as nothing said, in a URL too. `localhost` and the
loopback addresses do without. Each server of `DATABASE_READ_HOSTS` is judged by its own host.

The certificate is always checked, with the name of the host. One of an authority of your own goes into
`DATABASE_TLS_ROOTS`.

**TLS needs PostgreSQL 18 or newer.** The client speaks TLS 1.3 with the key exchange X25519 alone, which no older
server offers. For an older one on another machine, take a network that encrypts by itself, and disable TLS here.

## PgBouncer

In its transaction mode two statements may meet two sessions of the server, so set `DATABASE_PREPARED_STATEMENTS=0`.
Then each statement is prepared at each use, and nothing is kept.

What belongs to a session does not hold there: `hold()`, an advisory lock, and LISTEN need a connection to the server
itself. Transactions hold, and so do the time zone, the search path, and the name of the application.

## Values

Each type of the table "Values" of [`rattlevel_query`][rattlevel_query] goes to the server and comes back the same. What
its `Value` has no case for comes as `Value::Text`, with the text that the server writes for it:

- an array, such as `{1,NULL,3}`,
- a `numeric` that is NaN or infinite,
- a date or an instant that is infinite, or beyond the years 0 to 9999, and the time `24:00:00`,
- a value of any other type, such as an `interval`, or an enum of the server, which a type with
  `#[derive(DatabaseEnum)]` reads.

A `Time` and a `LocalDateTime` are bound with the type that `rattlevel_query` writes beside them, `$1::time` and
`$1::timestamp`. A document alone is a text whose type the server infers, so it fits a `json` and a `jsonb` alike. Where
nothing tells the type, such as in `select $1`, it is `text`, and a cast says another one.

**The number of changed rows** is that of the server, and 0 for a statement that only reads, by its first word behind
the comments as PostgreSQL reads them. One that begins with `with` can do either, so it keeps the number of the server,
which counts the rows it gave where it only reads.

## What only PostgreSQL can

`connection_of` gives the connection of the client beneath a `raw()` of `rattlevel_database`, and `None` for that of
another driver. No deadline holds there unless `set_call_deadline` sets one. Give the connection back by `finish`.

**COPY** in and out, for many rows at once:

```rust
async fn load_books(database: &Database, lines: &[u8]) -> Result<u64> {
    let mut raw = database.raw().await?;
    let mut added = 0;
    if let Some(connection) = connection_of(&mut raw) {
        let mut copy = connection.copy_in("copy books (id, title) from stdin").await?;
        copy.send(lines).await?;
        added = copy.finish().await?;
    }
    raw.finish().await?;
    Ok(added)
}
```

One that is dropped before its `finish` adds nothing. From the `raw()` of a transaction it belongs to that transaction.
A COPY by `run` of a `Database` is an error and ends the connection.

**An advisory lock**, for what one process alone does at a time:

```rust
async fn write_report(database: &Database) -> Result<bool> {
    let mut raw = database.raw().await?;
    let mut is_mine = false;
    if let Some(connection) = connection_of(&mut raw) {
        if let Some(lock) = connection.try_advisory_lock(42).await? {
            is_mine = true;
            // … what one process alone does …
            lock.release().await?;
        }
    }
    raw.finish().await?;
    Ok(is_mine)
}
```

The lock is over with the use of the connection at the latest, and with the process that held it.

**LISTEN** takes a connection of its own, which `config.server()` opens with the login and the TLS of the others:

```rust
use rattlebell__rattlevel_postgres::rattlebell__postgres_async::{self as client, Channel, Heard};

async fn hear_orders(config: PostgresConfig, handle: Handle, log: Log) -> Result<()> {
    let database = client::Database::new(&handle, Connecting, config.server());
    let mut subscription = database.subscribe(vec![Channel::new("orders")?]);
    loop {
        match subscription.next().await {
            Ok(Heard::Listening) => log.info("read all that waits in the table"),
            Ok(Heard::Notification(heard)) => log.with("order", heard.payload).info("read this one"),
            Err(error) => log.with_error(&error.into()).warn("the next call connects again"),
        }
    }
}
```

The loop never gives up, also where the server refuses the login, as one does that is about to start again. The pause
before each further attempt grows from 100 milliseconds to 30 seconds.

What was sent while the connection was broken is lost, and `Heard::Listening` comes after each break. So keep the work
in a table and take a notification as the bell. One goes out by `select pg_notify('orders', '7')` on a `Database`, in a
transaction at its commit.

## Migrations

The `Migrator` of `rattlevel_database` runs over this driver as it is. On PostgreSQL a change of a schema belongs to its
transaction, so a migration that fails, that is dropped, or whose process dies leaves nothing of itself.

**An index on a table that is written to meanwhile** is made by `create index concurrently`, which runs in no
transaction. Where it fails, by a value that is there twice or a lost connection, the server keeps the index and marks
it as invalid, and no query uses it. So drop what an earlier try left first:

```rust
use rattlebell__rattlevel_database::migrations::{Migration, Steps};
use rattlebell__rattlevel_query::Raw;

fn index_orders(steps: &mut Steps) {
    steps.run(Raw::from_trusted("drop index concurrently if exists orders_by_user"));
    steps.run(Raw::from_trusted("create index concurrently orders_by_user on orders (user_id)"));
}

let index = Migration::one_way("2026_12_24_index_orders", index_orders).outside_transaction();
```

- **One process at a time** holds by an advisory lock of the session, which goes with a process that dies. Migrate over
  a connection to the server itself where the application goes through a PgBouncer in transaction mode.
- **A table without a schema** is made in the first schema of `DATABASE_SEARCH_PATH` that is there, the record of the
  migrations too. No migration makes that schema before the record needs it, so create it with the database.
- **`Fresh` drops** by `cascade` what is in every schema on the search path. The view of another schema over such a
  table goes with it, and so does a column there whose type goes. An extension stays, with its types and functions.

## What goes wrong

A failure is a `DatabaseError` of `rattlevel_database`, with the SQLSTATE of the server, the name of the constraint, and
the position in the text. The words of the server stay out, since they repeat values.

| `FailureKind` | From the server |
| --- | --- |
| `UniqueViolation`, `CheckViolation`, `NotNullViolation` | `23505`, `23514`, `23502` |
| `ForeignKeyViolation` | `23503`, and `23001`, which `on delete restrict` gives from version 18 on |
| `Deadlock`, `SerializationFailure` | `40P01`, `40001`, after which `retry_transaction` tries again |
| `LockUnavailable` | `55P03`, by `nowait` or `lock_timeout` |
| `TransactionFailed` | `25P02`, a statement behind one that failed in the same transaction |
| `Cancelled` | `57014`, by `pg_cancel_backend` or `statement_timeout` |
| `ConnectionLost` | whatever ends the connection, such as `pg_terminate_backend` or a restart |
| `Unreachable` | no connection at all, with a code where the server refused the login |
| `Other` | any other SQLSTATE |

- **A migration that changes the columns of a statement can fail it once.** A connection that kept the statement
  prepares it anew by itself, but not in an open transaction, which has failed then with `0A000`. It is an `Other`, so
  `retry_transaction` does not try again. Restart the application behind such a migration.
- **A connection that the server ended while it lay idle can fail one call**, within a second of its last use. After
  that second `rattlevel_database` checks each one before it lends it.
- A `PREPARE` that a program runs by hand stays in the session, while all else that a use leaves there is given up.

## What is proven

`bell check`, the verified build of bell, proves this, and no proof takes an axiom:

- **Which element of an array stands in quotes** in the text of "Values": exactly one that is empty, that matches `NULL`
  in letters of either case, or that holds `"`, `\`, `{`, `}`, `,`, a space, or a byte from the tab to the carriage
  return. The words are those of section 8.15.6 of the documentation of PostgreSQL. The function that decides it always
  ends and never panics.

**Nothing is stated of the text of the whole array**, which another function puts together around these quotes: the
tests compare it with what a server writes. No other function here states a contract.

## Not here

- No Unix sockets, and no login by a certificate of the client.
- No way to declare the type of a parameter that a program writes into raw SQL: a cast there says it.
- No list of hosts of which the one that answers counts: a change of the server is a change of the configuration.

PostgreSQL from version 15 on. The tests of the repository run on 15 and 18.

## License

Apache License 2.0, see [LICENSE](LICENSE).

[rattlevel_app]: https://rattlebell.com/packages/rattlebell__rattlevel_app
[rattlevel_database]: https://rattlebell.com/packages/rattlebell__rattlevel_database
[rattlevel_query]: https://rattlebell.com/packages/rattlebell__rattlevel_query
[postgres_async]: https://rattlebell.com/packages/rattlebell__postgres_async
