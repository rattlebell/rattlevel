# @rattlebell/rattlevel_mysql

MySQL and MariaDB for the web framework rattlevel: the driver that [`rattlevel_database`][rattlevel_database] opens its
connections with, and its configuration from the variables of an application. The connections are those of the client
[`mysql_async`][mysql_async], which stays in reach for what only these servers can.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet. Under 0.x a minor
version may break the API.

## Example

`bell add @rattlebell/rattlevel_mysql` adds it. A program lists it beside the other packages of rattlevel that it
names, but not `beasync`, since `sockets!` of `rattlevel_app` and `mysql_connector!` reach that by themselves:

```rust
#![dialect(Rust)]

use rattlebell__rattlevel_app::{
    config, sockets, Application, Env, FromEnv, Handle, Log, ServerAddress, Service, Services,
};
use rattlebell__rattlevel_database::{Database, DatabaseSettings, Databases};
use rattlebell__rattlevel_http::{Path, Result, Router, Routes};
use rattlebell__rattlevel_mysql::{mysql_connector, MySqlConfig};
use rattlebell__rattlevel_query::{col, table};

sockets!(Listening, Stream);
mysql_connector!(Connecting, Stream);

config! {
    pub struct AppConfig {
        pub address: ServerAddress,
        pub database: MySqlConfig,
    }
}

async fn show_title(Service(database): Service<Database>, Path(id): Path<i64>) -> Result<String> {
    let title = table("books").filter(col("id").eq(id)).select(["title"]);
    Ok(database.one::<(String,)>(&title).await?.0)
}

fn define_routes(routes: &mut Routes) {
    routes.get("/books/{id}", show_title);
}

async fn open_databases(config: MySqlConfig, handle: Handle, log: Log) -> Result<Databases> {
    Ok(Databases::open(&handle, &log, DatabaseSettings::new(config.connection(&handle, Connecting)))?)
}

async fn close_databases(databases: Databases) -> Result<()> {
    databases.close().await;
    Ok(())
}

fn build_application(config: &AppConfig) -> Application {
    let services = Services::new().value(config.database.clone()).single(open_databases);
    Application::new(Router::new().routes(define_routes))
        .services(services.scoped(Database::for_request))
        .on_stop(close_databases)
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let config = AppConfig::from_env(&Env::load()?)?;
    build_application(&config).run::<Listening>(config.address.socket())?;
    Ok(())
}
```

`mysql_connector!` declares the connector that `connector!` of `rattlevel_app` does, and writes beside it the calls of
the client that the driver makes, since the verified build refuses a library that awaits them. The connector serves
every other client too, that of PostgreSQL among them. A program that has one already adds the calls to it by its name
alone:

```rust
connector!(Connecting, Stream);
mysql_connector!(Connecting);
```

A program that serves nothing declares the socket alone, by `sockets!(Stream)`. One with sockets of another kind
implements `MySqlConnector` for their connector and gives `Connecting::calls()` there, since the calls are the same over
each socket.

## Configuration

`MySqlConfig` is a section of `config!` and reads the variables of `DATABASE`. For a second database,
`MySqlConfig::from_env(&env.prefixed("REPORTS"))` reads the same ones behind that prefix, `REPORTS_DATABASE_URL` and so
on. The server is said by a URL or by its parts:

| Variable | What it says |
| --- | --- |
| `DATABASE_URL` | the server and the login, `mysql://shop:…@db.example.com:3306/orders`, or `mariadb://…` |
| `DATABASE_HOST`, `_USER`, `_NAME` | the same by its parts: the server, the user, and the database |
| `DATABASE_DIALECT` | which of the two servers it is, `mysql` or `mariadb`; a login by its parts needs it |
| `DATABASE_PORT` | the port beside them, 3306 unless it is set |
| `DATABASE_PASSWORD` | the password, also beside a URL that has none |
| `DATABASE_READ_HOSTS` | servers that are only read, `db-2,db-3:3307,[::1]:3306`, else at the port of the first one |
| `DATABASE_TLS` | `require` or `disable`, see "TLS" |
| `DATABASE_TLS_ROOTS` | a PEM file with the authorities to trust, in place of those of the system |
| `DATABASE_SERVER_KEY` | a PEM file with the public key of the server, for a login without TLS, see "TLS" |
| `DATABASE_PREPARED_STATEMENTS` | how many statements one use of a connection keeps, 100 unless it is set, and one at least |
| `DATABASE_POOL_CONNECTIONS` | the most connections to each server at one time, 10 unless it is set |

- **The other limits of the pool** are `DATABASE_POOL_IDLE`, `_POOL_WAIT`, `_POOL_LIFE`, and `_POOL_IDLE_TIME`, as
  `read_limits` of `rattlevel_database` says. A URL takes the parameters of `mysql_async`.
- **Every fault comes at once, by its key and never with its value**, as those of `config!` do. Where nothing is said of
  a server, the one fault is the missing `DATABASE_URL`.
- **A variable that says what the URL says too is a fault**, also where both say the same, since nobody who reads the
  two could tell which one counts. So `DATABASE_DIALECT` is one beside every URL, whose scheme says it.
- **A URL without a database is a fault**, since the statements and the lock of the migrations need one. So is an
  `answer-timeout`: `ConnectionSettings::deadline` holds each call in its place, and the statements of a migration have
  no deadline at all.
- **The first connection finds out which server answers.** A MariaDB behind `mysql://`, a MySQL behind `mariadb://`, and
  a server older than the supported ones are `Unreachable`, with a detail that says what to change. An application that
  is to fail at its start for it calls `Databases::check()` in a hook of `on_start`.
- The connection is over TCP alone, so the path of a Unix socket is no host.
- Without variables, `MySqlConfig::new` takes a `ServerKind` and the `Settings` of `mysql_async`, and `reader` and
  `limits` add the rest.
- `MySqlConfig` holds the password, so it has no `Debug` and no comparison.

**A session has the same settings on every server**, whatever that one has as its default: the strict SQL mode, UTC,
`utf8mb4`, and the collation `utf8mb4_0900_ai_ci` on MySQL and `utf8mb4_uca1400_ai_ci` on MariaDB. The collation decides
where two values meet that belong to no column. A comparison with a column follows that of the column, so a table with
another one works as it is. A value that the character set of the column does not hold is an error there, such as an
emoji beside a `latin1`.

The mode refuses a query by `1055` that asks for a column which its groups do not decide. MySQL and PostgreSQL know that
the primary key decides the whole row. MariaDB does not, so name each such column beside the key there:
`group_by(("id", "votes"))`.

**What a use of the connection leaves behind is gone with it**: what it set, its locks, its temporary tables, and its
prepared statements. So a statement by itself is prepared each time, and one that repeats in a transaction or on the
connection of `hold` once. Such a held connection sees no change of a column's character set on MySQL, whose kept
statements refuse a text for it by `3988`: hold another one behind the migration.

## TLS

**A server on another machine needs TLS, unless `DATABASE_TLS=disable` or `ssl-mode=DISABLED` says otherwise.** The
default of many clients, `PREFERRED`, goes on in the clear where the server offers no TLS, so whoever stands on the way
decides about it. Here it counts as nothing said, in a URL too. `localhost` and the loopback addresses do without. Each
server of `DATABASE_READ_HOSTS` is judged by its own host.

The certificate is always checked, with the name of the host. One of an authority of your own goes into
`DATABASE_TLS_ROOTS`. The one that a MariaDB makes for itself at its start names no host, so give the server another
one.

**No MySQL can be reached over TLS yet.** The client offers the key exchange X25519 alone, and MySQL up to 9.7 takes
P-256, P-384, and P-521 alone. MariaDB takes X25519. For a MySQL on another machine, take a network that encrypts by
itself, and set `DATABASE_TLS=disable` with `DATABASE_SERVER_KEY`.

**Without TLS the password goes under the key of the server**, which MySQL asks for by `caching_sha2_password`. The rest
goes in the clear.

- `DATABASE_SERVER_KEY` names a copy of the `public_key.pem` in the data directory of the server. One file serves the
  servers of `DATABASE_READ_HOSTS` too, so give all of them the same pair of keys.
- A server on this machine is asked for its key. One on another machine never is, since whoever stands on the way could
  answer with a key of their own. `get-server-public-key` in a URL changes neither.
- Without the key such a login can go well for days, as long as the server remembers the account, and fails once it
  starts again. So name the key from the first day.

## Values

Each type of the table "Values" of [`rattlevel_query`][rattlevel_query] goes to the server and comes back the same. What
its `Value` has no case for comes as `Value::Text`, with the text that the server writes for it: a date with a month or
a day of 0, and a `time` that is negative or longer than a day.

- **An unsigned integer** comes as the next wider one with a sign, and a `bigint unsigned` as `Value::UnsignedBigInt`.
  So does a `bit`.
- **A document** is a `json` of MySQL and a text of MariaDB. A `Json<T>` reads both.
- **A `datetime` has no time zone** and reads as a `LocalDateTime`, or as an instant in UTC. A `timestamp` is one.
- **Both keep whole seconds** unless the column says more, as a `time` does: MySQL rounds a fraction there, and MariaDB
  cuts it. Declare `datetime(6)` for a column that holds microseconds.

**The number of changed rows** is 0 for a statement that only reads, and else what a caller asks for:

- An update counts the rows it found, also those that had the new values already, as PostgreSQL counts them.
- An upsert counts as the server does: 1 for a row that was added, 2 for one that changed, and 0 for one that stayed.
- `replace` counts a row that it put in the place of another one twice.
- A query of the form `with … into @variable` that has the word `delete` anywhere, such as in a text, counts 1. The
  server counts the row that it read, and its answer is that of a delete.

**The key of `insert_for_key`** is that of a column with `auto_increment`, of several rows the first one's. MariaDB
gives it by `returning`, and MySQL in its answer, which holds less:

- It is for a key that the server makes. Where the rows bring their own, take it from them: of several such rows MySQL
  answers the last one's, also of one that a conflict left out. A negative one is `None` there, since MySQL answers it
  like one beyond an `i64`.
- An upsert that leaves its row as it was is `None` on MySQL.

**The rows of a statement come as they are read** by `rows`, but those of a `show` and of whatever else goes to the
server as a text, such as a `check table`: they are in memory as a whole, within what the client takes for one answer.

**`show warnings`** gives those of the statement before it on the same connection, so take both on one of `hold`.
MySQL refuses `select @@warning_count` by `1295`: ask `show count(*) warnings` in its place.

## Transactions

**These servers end a transaction by themselves**: at each change of the schema, at `lock tables`, at a deadlock, and at
whatever else a server does it for. The protocol does not say so. So the driver asks the server wherever a statement in
a transaction failed, or may have ended it. It sets a savepoint `rattlevel_probe` and releases it again, which fails
outside of a transaction and changes nothing inside of one. A statement behind such an end does not run by itself, but
is `DatabaseError::Ended`.

- A transaction in which nothing failed and nothing changed the schema costs no question.
- A unique key that is there twice fails its statement alone, and so does a lock that was not free in time. The
  transaction goes on, other than on PostgreSQL.
- `create temporary table` leaves the transaction open.
- A `call` can commit, and so can a block `begin not atomic` of MariaDB, so the driver asks behind each of them.

**`repeatable read` is the default**, where PostgreSQL has `read committed`: a query sees the rows as the first one of
the transaction found them. An update of a row that another one changed since sees it as it is now, but on MariaDB from
11.6 on, where it is a `SerializationFailure`. `TransactionOptions::isolation` says another level.

## What only MySQL and MariaDB can

`connection_of` gives the connection of the client beneath a `raw()` of `rattlevel_database`, and `None` for that of
another driver. No deadline holds there unless `set_answer_timeout` sets one. Give the connection back by `finish`.

**A lock by name**, for what one process alone does at a time:

```rust
async fn write_report(database: &Database) -> Result<bool> {
    let mut raw = database.raw().await?;
    let mut is_mine = false;
    if let Some(connection) = connection_of(&mut raw) {
        if let Some(lock) = connection.lock("orders: nightly report", Duration::ZERO).await? {
            is_mine = true;
            // … what one process alone does …
            lock.release().await?;
        }
    }
    raw.finish().await?;
    Ok(is_mine)
}
```

The name counts for the whole server and not for the database, so put that one in front. The lock is over with the use
of the connection at the latest, and with the process that held it.

- **`run_script`** runs a text of many statements, with the `delimiter` that a trigger or a procedure needs.
- **`warnings`** gives what the server had to say of the last statement.
- **A connection of its own** opens `Client::new(&handle, Connecting, config.server())` of `mysql_async`, with the login
  and the TLS of the others.

This is the way of a program. The verified build refuses a library that awaits a call of `mysql_async` 0.1.0, as "The
verified build" in CONTRIBUTING.md of the repository says, so a library stays with the functions of a `Database`.

## Migrations

The `Migrator` of `rattlevel_database` runs over this driver as it is.

- **A migration is not whole or nothing here**, since the server commits each change of the schema by itself. One that
  fails leaves the steps before the failure and no row in the record, and `moved()` of its error does not name it. So
  give a migration one change, and it is as good as whole. After a failure in a longer one, take back by hand what its
  first steps did, and run it again.
- **One process at a time** holds by `get_lock`, under a name of the database and of the table of the record. It goes
  with a process that dies. The lock belongs to one server, so migrate over the one that is written to.
- **`Fresh` drops** the tables, views, routines, events, and sequences of the database that the URL names, and nothing
  of another one.
- An `alter table` of a large table takes its time, and no deadline cuts it. What waits for that table meanwhile has the
  deadline of its own call.

## What goes wrong

A failure is a `DatabaseError` of `rattlevel_database`, with the number of the error as its code and the name of the
constraint. The words of the server stay out, since they repeat values.

| `FailureKind` | From the server |
| --- | --- |
| `UniqueViolation` | `1062`, `1586` |
| `ForeignKeyViolation` | `1451`, `1452`, `1216`, `1217` |
| `CheckViolation` | `3819` of MySQL, `4025` of MariaDB |
| `NotNullViolation` | `1048`, `1364` |
| `Deadlock` | `1213`, after which `retry_transaction` tries again |
| `SerializationFailure` | `1020` of MariaDB, where a row changed behind the snapshot, from version 11.6 on; the same |
| `LockUnavailable` | `1205`, by `nowait` or `innodb_lock_wait_timeout`; `3572` and `3058` |
| `Cancelled` | `1317`, by `kill query`; `3024` of MySQL and `1969` of MariaDB, by a limit of the server |
| `ConnectionLost` | whatever ends the connection, such as `kill`, `wait_timeout`, or a restart |
| `Unreachable` | no connection at all, with a code where the server refused the login |
| `Other` | any other number |

- **The name of a constraint** is read from the text of the error. The primary key is `PRIMARY` on both. MySQL gives
  none for a table with a dot in its name, and MariaDB calls the check of a `json` column after the table and the
  column.
- **A statement above `max_allowed_packet`** never ran, and the server ends the connection for it. It is an `Other` with
  `1153`. The limit is 64 MiB on MySQL and 16 MiB on MariaDB unless the server is set to another one.
- **A connection that the server ended while it lay idle can fail one call**, within a second of its last use. After
  that second `rattlevel_database` checks each one before it lends it, so `wait_timeout` is no concern.
- **`use` and `set role` end the connection** once its use is over, since no reset takes them back. Take a configuration
  of its own for another database.
- A call that is cut or beyond its deadline is ended by `kill query`, over a second connection. It needs no right beyond
  that to log in, and a place under `max_connections`.

## Not here

- No Unix sockets, no login by a certificate of the client, and no other method than `caching_sha2_password` and
  `mysql_native_password`.
- No name of the application in the list of the server's processes, since the client sends none.
- No variable for the collation of a session.
- No `load data local infile`: a server that asks for a file of this machine ends the connection.
- No word on a proxy that hands one session of the server to several clients, such as ProxySQL. The tests run against
  the servers themselves.

MySQL from version 8.4 on, and MariaDB from 10.11 on. The tests of the repository run on MySQL 8.4 and 9 and on MariaDB
10.11 and 11.8.

## License

Apache License 2.0, see [LICENSE](LICENSE).

[rattlevel_database]: https://rattlebell.com/packages/rattlebell__rattlevel_database
[rattlevel_query]: https://rattlebell.com/packages/rattlebell__rattlevel_query
[mysql_async]: https://rattlebell.com/packages/rattlebell__mysql_async
