# @rattlebell/rattlevel_sqlite

SQLite for the web framework rattlevel: the driver that [`rattlevel_database`][rattlevel_database] opens its connections
with, and its configuration from the variables of an application. The connections are those of the client
[`sqlite`][sqlite], a port of SQLite to Rattle with no C, which stays in reach for what only SQLite can.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet. Under 0.x a minor
version may break the API.

## Example

`bell add @rattlebell/rattlevel_sqlite` adds it. A project that pins a compiler before
`rattle-foundation@0.1.0-preview.4` raises it first, by `bell toolchain install`: rattlebell.com proved the client with
none of those, so bell holds it back there. There is no server to start and no connector to declare:

```rust
#![dialect(Rust)]

use rattlebell__rattlevel_app::{
    config, sockets, Application, Env, FromEnv, Handle, Log, ServerAddress, Service, Services,
};
use rattlebell__rattlevel_database::{Database, DatabaseSettings, Databases};
use rattlebell__rattlevel_http::{Path, Result, Router, Routes};
use rattlebell__rattlevel_query::{col, table};
use rattlebell__rattlevel_sqlite::SqliteConfig;

sockets!(Listening, Stream);

config! {
    pub struct AppConfig {
        pub address: ServerAddress,
        pub database: SqliteConfig,
    }
}

async fn show_title(Service(database): Service<Database>, Path(id): Path<i64>) -> Result<String> {
    let title = table("books").filter(col("id").eq(id)).select(["title"]);
    Ok(database.one::<(String,)>(&title).await?.0)
}

fn define_routes(routes: &mut Routes) {
    routes.get("/books/{id}", show_title);
}

async fn open_databases(config: SqliteConfig, handle: Handle, log: Log) -> Result<Databases> {
    Ok(Databases::open(&handle, &log, DatabaseSettings::new(config.connection(&handle)))?)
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

`SqliteConfig` is a section of `config!` and reads the variables of `DATABASE`. For a second database,
`SqliteConfig::from_env(&env.prefixed("REPORTS"))` reads the same ones behind that prefix, `REPORTS_DATABASE_URL` and so
on:

| Variable | What it says |
| --- | --- |
| `DATABASE_URL` | the database, see below; the only one that has to be set, unless the program names a file for itself |
| `DATABASE_LOCK_WAIT` | how many seconds a statement waits for the lock of another connection, 5 unless it is set, and one at least |
| `DATABASE_JOURNAL_MODE` | how a change stays whole in a crash: `wal`, which is the default, `delete`, `truncate`, or `persist` |
| `DATABASE_PREPARED_STATEMENTS` | how many statements each connection keeps, 100 unless it is set |
| `DATABASE_POOL_CONNECTIONS` | the most connections at one time, 10 unless it is set |

| `DATABASE_URL` | The database |
| --- | --- |
| `sqlite:data/shop.db` | a file, from the working directory on |
| `sqlite:/var/lib/shop.db` | a file by its whole path |
| `sqlite:data/shop.db?mode=ro` | a file that is there already, and is only read |
| `sqlite::memory:` | an empty database in memory, see "A database in memory" |
| `data/shop.db` | the path alone, taken as it is |

- **In a URL a sign can be escaped**, such as `%20` for a blank, and a `?`, a `#`, and a `%` of the path have to be. A
  path alone has no escapes. One with a colon needs a `./` before it, or it reads as a URL.
- **The file is created where it is missing, and its folder is not.** SQLite keeps its log or its journal beside the
  file, so the application has to be able to write in the folder too.
- **The other limits of the pool** are `DATABASE_POOL_IDLE`, `_POOL_WAIT`, `_POOL_LIFE`, and `_POOL_IDLE_TIME`, as
  `read_limits` of `rattlevel_database` says.
- **Every fault comes at once, by its key and never with its value**, as those of `config!` do.
- **A variable that has no sense here is a fault**, and is not passed over: `DATABASE_HOST`, `_PORT`, `_NAME`, `_USER`,
  `_PASSWORD`, `_DIALECT`, `_READ_HOSTS`, `_TLS`, `_TLS_ROOTS`, `_SERVER_KEY`, `_APPLICATION_NAME`, `_SEARCH_PATH`, and
  `_TIME_ZONE`. Whoever sets one believes that it counts, such as a password that would protect nothing.
- **The first connection finds out whether the file is a database.** An application that is to fail at its start for it
  calls `Databases::check()` in a hook of `on_start`.
- Without variables, `SqliteConfig::file` takes a `DatabaseFile`, and `SqliteConfig::in_memory` none:

  ```rust
  let file = DatabaseFile::at("data/shop.db").journal(Journal::Truncate);
  let config = SqliteConfig::file(file).lock_wait(Duration::from_secs(10));
  ```

- **A program that is to run without any variable** names a file for where `DATABASE_URL` is not set, by
  `SqliteConfig::from_env_with_default(&env, DatabaseFile::at("shop.db"))`. Every other variable counts all the same,
  with its faults.

- No `Debug` of the configuration shows the path, which can hold a name.

## The defaults, and why

SQLite is made for one program that has its file alone, and keeps old programs as they were. A web application has many
requests at once, so some of its defaults are others here:

| Default | Why |
| --- | --- |
| foreign keys are on | SQLite leaves them off unless each connection asks for them, so a key would be declared and not kept. |
| a wait of 5 seconds for a lock | SQLite itself does not wait, so one of two requests that write at once would fail. Five seconds are long for a write and short for a visitor. |
| a transaction that may write takes the lock at its begin | `rattlevel_database` begins it by `begin immediate`. One that reads first and writes later would fail at once where another one wrote in between, whatever the wait. |
| the journal `wal` | Readers and the writer do not wait for each other there. With `delete`, the default of SQLite, a commit waits until nobody reads, and nobody can read while it writes the file. |
| each commit is on the disk before its answer | SQLite does so by itself, and it stays: a row that a visitor was told of is there behind a power cut too. |
| 100 kept statements for each connection | An application asks the same statements again and again, and need not have them compiled each time. |
| 64 MiB for the rows of one call | One query without a limit would fill the memory of all requests. `Database::rows` has no such limit. `SqliteConfig::answer_limit` says another one. |

- **The first connection gives the file the journal of the configuration**, with every row that it has. So a file of
  another program goes into WAL, where any other one of this machine can use it too. For that the connection waits until
  nobody reads or writes the file.
- **The way out of WAL waits for nobody.** Behind a `DATABASE_JOURNAL_MODE=delete` the first connection fails while
  another process has the file open, also one that does nothing, so end them all before that.
- **In WAL two files stand beside the database**, `-wal` and `-shm`, and what was committed last is in the first one.
  The last connection copies it into the database and deletes both, so `Databases::close` leaves one file that is
  whole. Behind a crash they stay, and the next connection takes them up, so move the database with them. For a copy
  beside a running application let the statement `vacuum into 'copy.db'` write it.
- **A file that is only read keeps the journal that it has**, so `DATABASE_JOURNAL_MODE` beside `?mode=ro` is a fault.
  For one in WAL the application needs the right to write in the folder, unless both files are there: a reader keeps
  its place in the log in `-shm`.

## One writer at a time

A database has one lock to write, and not one for each row. While one transaction writes, any other one waits at its
begin, for as long as `DATABASE_LOCK_WAIT` says, and is then an error of the kind `LockUnavailable`. Reading goes on
beside it, also while it commits. A transaction that reads sees one state of the database, that of its first look.

- **Keep a transaction short, and wait for nothing else in it**, such as a mail or another server. Every request that
  writes waits as long.
- **Say of a transaction that only reads that it does**, by `TransactionOptions::read_only()`. It takes no lock to write
  then, and any other one takes it at its begin, whatever it does later. **SQLite refuses no change in it**, unlike a
  server: one that writes after all fails at once, as `SerializationFailure`, where another one has written since its
  first look, and else its change is committed.
- **A long stream lets the log grow**: `rows` reads until its last row or until it is dropped, and what is committed
  meanwhile cannot go into the database before that. In any other journal it holds up each commit.
- **More connections help those who read** and not those who write.
- **Who waits longest does not come first.** SQLite has no queue, so each one tries again after a short pause. Under a
  steady load of writes some request can wait for its whole time.
- An answer of 503 for `LockUnavailable` tells a visitor to come back, and a wait above the deadline of a call, 30
  seconds unless `ConnectionSettings::deadline` says more, never comes to its end.

An application that writes all the time from many requests, or runs on several machines, needs a server. The file has to
be on a disk of this machine, since the locks of a network drive are not to be relied on.

## A database in memory

`SqliteConfig::in_memory()` is a database for a test, with nothing to clean up:

```rust
let databases = Databases::open(&handle, &log, DatabaseSettings::new(SqliteConfig::in_memory().connection(&handle)))?;
```

- **All connections of a pool share it**, with the locks and the journal that a file has, so a test sees what the
  application does with a file. SQLite itself gives each connection a database of its own.
- **Each call of `connection` makes a new one**, so two tests do not meet.
- It lives as long as its `Databases`, also while no connection is open.

## Threads

Each call of the client blocks its thread, for a read of the disk as for a lock. So **each connection has a thread of
its own**, and none runs on a worker of the runtime: a slow query holds up no other request. There are never more of
them than `DATABASE_POOL_CONNECTIONS` or `SqliteConfig::limits` says, also where one still works for a call that is
over.

- **A transaction stays on its connection**, and so on its thread, from its begin to its end.
- **A request that is dropped leaves nothing behind**, and neither does a call past its deadline. What it had in the
  queue does not begin, and the statement that runs is ended a tenth of a second later, also one that waits for a lock.
  Its transaction is rolled back, and the connection is free for the next one.
- **A stream that is left before its end** is ended in the same way. Within a transaction, one that only reads leaves
  that open. One that still writes takes the whole transaction back, and each further call in it is
  `DatabaseError::Ended`.
- **`Databases::close` ends every thread and waits for it**, for 5 seconds at most once its connection is back. Without
  `close` each one ends by itself once its connection is dropped, and with it the statement that it is at.
- **A closure of `work` runs to its end**, and only the statement that it is at is ended. One that computes by itself
  keeps its thread and its locks until it is done, also behind a `close`, and counts as one of the pool.
- **A pool whose threads all still work gives no connection.** A call waits until one of them is done, and is a
  `DatabaseError::NoConnection` where none is in time: a thread is waited for as long as `DATABASE_LOCK_WAIT` says and 5
  seconds more, and all of the wait takes no longer than `DATABASE_POOL_WAIT`.

## Values

Each type of the table "Values" of [`rattlevel_query`][rattlevel_query] goes to SQLite and comes back the same. SQLite
has five types of values, and a column takes each of them whatever its type says, unless its table is `strict`. A row
comes with what is there:

| SQLite | `Value` |
| --- | --- |
| null | `Null` |
| integer | `BigInt` |
| real | `Double` |
| text | `Text` |
| blob | `Bytes` |

- **A text that is not UTF-8 is an error**, and no value with other signs in it. Another program can have written one.
- **`now` and `current_timestamp` are in UTC**, and so are the instants of `rattlevel_query`.

**The number of changed rows** is that of the statement itself, without what its triggers and foreign keys changed. An
update counts the rows it found, also those that had the new values already. It is 0 for a statement that only reads or
changes the schema.

**The key of `insert_for_key`** comes by `returning`.

## What a use leaves behind

Nothing that the next one could meet. What a use of a connection left open, set, or attached is gone with it: a
transaction, a `pragma`, a temporary table, a second database, and what `last_insert_rowid()`, `changes()`, and
`total_changes()` tell. So a `select last_insert_rowid()` by itself is 0, and never the key of another request's row.
Take the key by `Database::insert_for_key`, or call the function in the transaction of the insert.

Where a program had the connection of the client, another one takes its place, since the client keeps a function or a
hook for as long as the connection is open. That costs about a millisecond.

## What only SQLite can

`connection_of` gives the connection beneath a `raw()` of `rattlevel_database`, and `None` for that of another driver.
Its `work` runs a closure over the `Connection` of the client, on the thread of that:

```rust
async fn load_samples(database: &Database) -> Result<()> {
    let mut raw = database.raw().await?;
    if let Some(connection) = connection_of(&mut raw) {
        connection.work(|connection| connection.run_script(SAMPLES)).await??;
    }
    raw.finish().await?;
    Ok(())
}
```

- The first `?` is for a connection that was lost, and the second one for the `Error` of the client. **The message of
  that can hold a value**, so mind where it goes. Its `Display` shows the kind and the code alone.
- **The closure is whole**: nothing else of the application runs on the connection meanwhile. No deadline holds for it,
  and it runs to its end once it has begun.
- **Let it end with the first error**, as `run_script` does by itself. Where the request is dropped, the statement that
  the closure is at fails as `ErrorKind::Interrupted`, and one that writes takes the whole transaction back. A
  statement behind that would run again, and stand by itself.
- It can take what it needs with it and give anything back that is `Send + 'static`, such as rows, but no statement and
  no transaction of the client.
- Within a transaction of `rattlevel_database` it is a part of that. Leave its end to `rattlevel_database`: behind a
  `commit` of your own each further call is `DatabaseError::Ended`.

## What goes wrong

A failure is a `DatabaseError` of `rattlevel_database`, with the extended result code of SQLite as its code, such as
`2067`. The words of the client stay out, since they can hold a value, and the driver says in its own what is known.

| `FailureKind` | From SQLite |
| --- | --- |
| `UniqueViolation` | `2067` of a unique index, `1555` and `2579` of a primary key |
| `ForeignKeyViolation` | `787`, and `1811` where `on delete restrict` keeps the row |
| `CheckViolation` | `275` |
| `NotNullViolation` | `1299` |
| `LockUnavailable` | `5` and `6`, where a lock was not free in time |
| `SerializationFailure` | `517`, where a transaction read first and writes behind the commit of another one |
| `Cancelled` | `9`, where something ended the statement |
| `AnswerTooLarge` | none: the rows of a call have more bytes than its limit |
| `Unreachable` | why no connection opens, such as `14` for a missing folder or right and `26` for a file of another kind; none where every thread of the pool still computes |
| `ConnectionLost` | none: the thread of the connection has ended |
| `Other` | any other one, such as `8` for a database that is only read, `13` for a full disk, and `11` for a damaged file |

- **The name of a constraint** is there for a check and for a unique index, as `unique` of the schema builder makes one.
  A primary key and a `unique` in the declaration of a table have none: SQLite makes up a name for their index, such as
  `sqlite_autoindex_users_1`, which counts them and so changes with another one. For a foreign key it tells no name.
- **A statement in a transaction that fails is taken back alone**, and the transaction goes on, other than on
  PostgreSQL. `insert or rollback` ends the whole transaction, and a full disk can do so. A statement behind that does
  not run by itself, but is `DatabaseError::Ended`.
- **What the client does not do is an `Other`** whose detail says so, and never a wrong answer. "Not here" names it.
- `Deadlock` does not come, since a transaction that may write has the one lock from its begin.

## Beside the drivers for servers

What an application notices that moves here from [`rattlevel_postgres`][rattlevel_postgres] or
[`rattlevel_mysql`][rattlevel_mysql], beside the one writer:

- `connection_of` gives no connection of the client itself, but `work` over it, since each of its calls blocks.
- There is one isolation level, and it is the strictest: `serializable`.
- No lock on a row, no copy that is only read, and no login. The rights of the file say who reads and writes it.
- One text has one statement, but for `run_script`.
- The client is slower than SQLite in C where a statement computes, and about as fast where a commit waits for the disk,
  as its README measures.
- **A condition on a query behind `from` is not taken into that so far**, so the inner query runs whole: a row of
  100,000 comes by its key at once, and behind `from` in a tenth of a second. Write the condition into the inner query.

## What only a server shows

The tests that the drivers for servers pass run over this one too, in the ordinary check. These stay with the servers,
each since SQLite has nothing that it could show:

| Test | Why not here |
| --- | --- |
| the level that a transaction asks for, and that one which only reads refuses a change | There is one level, `serializable`, and SQLite refuses no change there, as "One writer at a time" says. |
| a deadlock of two transactions, and the second attempt of the one that lost | Each writer takes the one lock at its begin, so neither has what the other one wants. |
| a row that another transaction holds, where nobody waits for it | There is no lock on a row. |
| a model created, changed, or put into the search while another open transaction writes it: `created_at_once_within_a_transaction`, `created_at_once_behind_a_snapshot`, `snapshot::writes_settled_by_a_retry`, `snapshot::search_settled_by_a_retry` | No two open transactions can write. |
| a job, a key, or a run that another open transaction changes: `key_taken_behind_a_look`, `races::waits_for_no_other`, `races::behind_a_look`, `run_behind_a_look` | The same. |
| a call that is cut within a statement, alone and in a transaction, and a stream that is left, whose statement is over at the server | No statement sleeps, and no second connection sees one. That the statement ends and the connection stays is tested by itself. |
| the deadline of a call, which ends its statement at the server | The same. |
| a statement that somebody ends at the server | Nobody but the pool ends a statement from beside. |
| a connection that the server ends, in use or idle | No server is there to end it. |
| a migration that its server or its caller ends in the middle | The same as for a statement and a connection. A process that dies in one is tested. |
| the end of a transaction of a test, and the locks of one that a program began itself, both as the server lists them | SQLite lists neither. That another connection can write behind them is tested. |
| a query that goes to the server that is only read | There is no such copy. |
| a server that is not there, a wrong password, and a missing database | There is no server and no login, and a missing file is created. Why a file does not open is tested. |
| a certificate of the server | There is no network, so no TLS. |
| a lock by name, and a deadline that a program sets at the client | The client has neither. |
| a transaction that a program leaves open at the client | The statements of the shared test are those of a server. A test of this driver alone has its own. |
| each mode in which a server reads the text of a statement | SQLite reads it in one way. |

Sessions and the tokens of programs have no test here, and none on the servers either: no driver keeps them. They stand
in a `RecordStore` of [`rattlevel_auth`][rattlevel_auth], which has one in memory, and
[`rattlevel_redis`][rattlevel_redis] another one.

## Not here

- **A transaction that changes two databases.** Beside one that is attached, the first statement that would change a
  second one is an `Other` and undone, and what the transaction did before can still be committed.
- **An extension of SQLite in C**, which the client loads none of. Full text search by `fts5` is part of it.
- **An encrypted file.**

## License

Apache License 2.0, see [LICENSE](LICENSE).

[rattlevel_auth]: https://rattlebell.com/packages/rattlebell__rattlevel_auth
[rattlevel_database]: https://rattlebell.com/packages/rattlebell__rattlevel_database
[rattlevel_mysql]: https://rattlebell.com/packages/rattlebell__rattlevel_mysql
[rattlevel_postgres]: https://rattlebell.com/packages/rattlebell__rattlevel_postgres
[rattlevel_query]: https://rattlebell.com/packages/rattlebell__rattlevel_query
[rattlevel_redis]: https://rattlebell.com/packages/rattlebell__rattlevel_redis
[sqlite]: https://rattlebell.com/packages/rattlebell__sqlite
