# @rattlebell/rattlevel_database

Databases for the web framework rattlevel: it runs what [`rattlevel_query`][rattlevel_query] builds. It holds the
connections of an application, gives each request a `Database`, reads rows as types, and runs transactions. It names no
database and no socket: a driver is a package of its own, and this one holds the traits it implements.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet. Under 0.x a minor
version may break the API.

## Example

```rust
use rattlebell__rattlevel_app::{Application, Service, Services};
use rattlebell__rattlevel_database::{ConnectionSettings, Database, Databases, DatabaseSettings};
use rattlebell__rattlevel_http::{Json, Path, Result, Router, Routes};
use rattlebell__rattlevel_query::{col, set, table};

async fn show_user(Service(database): Service<Database>, Path(id): Path<i64>) -> Result<Json<User>> {
    let user = database.one(&table("users").filter(col("id").eq(id))).await?;
    Ok(Json(user))
}

async fn place_order(Service(database): Service<Database>, Json(order): Json<NewOrder>) -> Result<Json<i64>> {
    let id = database
        .transaction(|database| async move {
            let stock = table("stock").filter(col("item").eq(order.item));
            database.run(&stock.decrement("count", 1)).await?;
            let row = set! { item: order.item, count: 1 };
            Ok(database.insert_for_key(&table("orders").insert([row]), "id").await?)
        })
        .await?;
    Ok(Json(id.unwrap_or(0)))
}

async fn close_databases(databases: Databases) -> Result<()> {
    databases.close().await;
    Ok(())
}

// In the start of the application, with the driver of its database:
let settings = DatabaseSettings::new(ConnectionSettings::new(driver)).slow_after(Duration::from_millis(500));
let databases = Databases::open(&handle, &log, settings)?;
Application::new(Router::new().routes(define_routes))
    .services(Services::new().value(databases).scoped(Database::for_request))
    .on_stop(close_databases)
```

## A `Database`

`Database` is one type for three places: over the pool of a connection, where each call takes a connection and gives it
back; on one connection, by `hold`; and in a transaction. So a function over `&Database` runs in each of them as it
stands, and in the transaction of a test too.

| Call | Gives |
| --- | --- |
| `run(&statement)` | how many rows it changed, 0 for one that only reads |
| `run_all(&statements)` | the same of several, all or none |
| `insert_for_key(&insert, "id")` | the key that the server made for the first row it added |
| `all::<T>`, `first::<T>`, `one::<T>` | every row, the first or `None`, the first or a 404 for the client |
| `value::<V>`, `column::<V>` | the one column of the first row, or of every row |
| `exists(&query)`, `count(&query)` | whether the query answers a row, and how many |
| `rows::<T>(&statement)` | a stream of the rows, for more than belong in memory |
| `chunks::<T>(query, &keyset, size)` | the rows in portions by their keys, for work that takes its time |
| `transaction`, `begin`, `after_commit` | see "Transactions" |
| `on(name)` | the `Database` on another connection |
| `with_deadline(..)` | the same with another deadline for each call |
| `hold()` | the same on one connection, for what belongs to a session of the server |
| `raw()` | the connection of the driver itself |

A statement is what a builder of `rattlevel_query` is, a `Raw`, or a `Statement` that was built. `T` is a type with
`FromRow`, a tuple by the order of the columns among them.

- `rows` holds a connection from its begin to its last row or its drop, and at most two portions of 500 rows in memory:
  the one that is read, and the one behind it. `chunks` holds no connection between two portions, so it stands for
  minutes without harm.
- `first`, `one`, and `value` of a `Query` ask for one row, in place of the limit that the query has itself.
- `insert_for_key` reads the key by `returning` where the dialect has it, else from the answer of the server, which on
  MySQL knows it of a column with `auto_increment` alone. Where a conflict leaves rows out, it is the key of the first
  one that was added, and `None` where none was.
- `run_all` on MySQL and MariaDB keeps what ran up to a change of the schema, which commits there.
- Each call has a deadline of 30 seconds, which `ConnectionSettings::deadline` and `with_deadline` set. It begins once
  the call has a connection, and holds for each portion of a stream. A call beyond it is cancelled on the server.

**What goes wrong** is a `DatabaseError`. `kind()` gives the `FailureKind` on which a program acts, such as
`UniqueViolation`, `ForeignKeyViolation`, `Deadlock`, or `ConnectionLost`, and `constraint()` the name of what was
violated, where the server tells it. By `?` in a handler it is a 500 whose text goes into the log and not to the client.
The text shows the statement with its placeholders, and never a value.

This package calls code of the application: the hook of `on_call`, the closures of `transaction` and
`retry_transaction`, the work of `after_commit`, and what a type does as a `FromRow` or a `ToStatement`. A panic there
ends the process, with every other request in it, so give an `Err` in its place.

## Connections

The pool is [`pool_async`][pool_async], one for each address, whose `Limits` and `TakeError` this package gives on.
`read_limits(&env.prefixed("DATABASE"))` reads the limits from the variables, for the configuration of a driver.

- **More than one database**: `connection_names!` declares the names of the others as types, so a misspelled one does
  not compile. `DatabaseSettings::names::<AppConnections>()` holds the settings to them: a declared name without a
  connection is a fault of the start, and so is a connection that stands twice.
- **`Databases::open` gives every `SettingsFault` at once**: those of the names, an address that is only read and speaks
  another dialect than its writer, and limits with which no call would ever get a connection.
- **Copies that are only read**: `ConnectionSettings::reader(driver)` adds an address. A `Query` goes to one of them in
  turn. Everything else goes to the writer: a change, raw SQL, which can write by a function in a `select`, a query that
  locks rows, and every transaction. A copy that cannot be reached is passed over for ten seconds, of which the log
  hears with the cause, and where none can be reached, the writer answers. One that says nothing until the `wait` of
  the pool is over counts as such too, so that wait is what a request loses to it, at most once in ten seconds.
- **A request reads what it wrote**: after its first call to the writer of a connection, each later one goes there. That
  is why the `Database` of a request comes from `Database::for_request` as a scoped service. One that a single service
  keeps for good reads from the writer for ever after its first write, so let such a service keep the `Databases` and
  ask it for a `database()` each time.
- **Nothing is connected at the start**, so an application starts without its database, and each call says then what is
  missing. `Databases::check()` as a hook of `on_start` asks each address, for one that is to fail instead.

## Transactions

```rust
let receipt = database.transaction(|database| async move { … }).await?;

let options = TransactionOptions::new().isolation(IsolationLevel::Serializable);
database.retry_transaction(options, 3, |database| async move { … }).await?;

let transaction = database.begin().await?;
transaction.run(&change).await?;
transaction.commit().await?;
```

- The closure commits with an `Ok` and rolls back with an `Err`. A `Transaction` that is dropped rolls back, so a
  request that is cut leaves nothing half done.
- **A transaction in a transaction is a savepoint**: its rollback takes back what ran in it alone. While it is open, the
  outer one refuses every call by `InnerTransactionOpen`, since what ran there would come and go with the inner one. A
  savepoint has no isolation level and is never only read, so options within a transaction are `NestedOptions`.
- `retry_transaction` calls the closure anew after a deadlock and a serialization failure, up to so many attempts, with
  a pause that doubles from 10 ms. Any other error ends it. What the closure does beside the database happens again.
- **`after_commit(future)`** runs the future once the outermost transaction is committed, and drops it where that one,
  or the savepoint it was given in, rolls back. For a job, an event, or a mail that must not tell of what is taken back.
  It runs once the connection is on its way to the pool, and at once outside of a transaction. Of several each runs
  after the one before, those of a savepoint in the place of its commit. An error goes into the log, and the commit
  stands: an error of the call would say that nothing was written, and a caller that tries again would write twice.
- The commit runs in a task of its own with the work behind it, so a request that is cut meanwhile loses neither.
  `Databases::close` waits for these tasks.
- An `Err` of a commit whose connection was lost leaves open whether the server committed. Nobody can know.
- **A call that is cut in a transaction ends it**, by a deadline too, since nobody knows what became of it. Each further
  call is `Ended`, and nothing is kept.
- MySQL and MariaDB end a transaction by themselves at each change of the schema and at a deadlock. The transaction is
  over then, and a further statement in it is `Ended`, in place of one that would run alone.

## Migrations

The module `migrations` changes the schema step by step, each step once on every database.

```rust
use rattlebell__rattlevel_database::migrations::{Migration, MigrationCommand, Migrator, RollBack, Steps};
use rattlebell__rattlevel_query::schema::{alter, create, drop, id, string, unique};

fn create_users(steps: &mut Steps) {
    steps.change(create("users").add(id("id")).add(string("email", 255)).add(unique("email")));
}

fn drop_users(steps: &mut Steps) {
    steps.change(drop("users"));
}

fn add_slugs(steps: &mut Steps) {
    steps.change(alter("posts").add(string("slug", 80).nullable()));
    steps.work("give each post a slug", fill_slugs); // an async function of a `Database`
}

let migrator = Migrator::new(databases.database(), vec![
    Migration::new("2026_12_24_create_users", create_users, drop_users),
    Migration::one_way("2026_12_27_add_slugs", add_slugs),
])?;
for moved in migrator.run(MigrationCommand::Run).await? {
    println!("{} in batch {}", moved, moved.batch());
}
```

- **The list is the order.** Nothing finds a migration by itself, and a name that is empty or stands there twice is a
  fault of `Migrator::new`. A new one goes to the end. A name never changes once it ran anywhere.
- `up` and `down` only write down what is to happen: `change` takes a change of the schema, `run` a statement, and
  `work` an async function that reads before it writes. So a preview calls them too. `one_way` has no `down`.
- Each command gives values, the migrations it moved with their direction and batch, and prints nothing.

| Command | Does |
| --- | --- |
| `Run` | what did not run yet, as one batch |
| `RunStepwise` | the same, each in a batch of its own |
| `RollBack(RollBack::LastBatch)`, `Steps(n)`, `Batch(n)` | takes back the last batch, the last `n`, or the batch `n` |
| `Reset` | takes back all |
| `Refresh` | takes back all and runs all |
| `Fresh` | drops every table of the database, whoever made it, and runs all |

- `status()` says of each migration whether it ran and in which batch, is pending, is pending behind one that ran later,
  or ran and is not in the list. `preview(command)` gives the statements that a command would run. Both take no lock and
  only read, also on a database without a record.
- On SQLite a preview has `PlannedStep::DependsOnTable` for a table that is built anew after a step that may have
  changed it, since the statements follow from the table as it is by then.
- **The record** is the table `migrations` with the columns `migration` and `batch`, or the one of `Migrator::table`. A
  name in it has at most 255 characters.
- **A migration is a transaction with its row of the record**, so it ran or it did not. MySQL and MariaDB commit each
  change of the schema by itself: a migration that fails there leaves the steps before the failure and no row, so a
  small one is easier to mend. `outside_transaction()` is for a statement that runs in none, such as
  `create index concurrently`. Give such a migration one step.
- **One process at a time migrates a database.** Another one waits, a minute or for `lock_wait`, and then fails with
  `MigrationFault::LockTaken`. The lock belongs to the connection, so it goes with a process that dies. A pooler that
  gives each transaction another connection, such as PgBouncer in that mode, breaks it: migrate past it.
- On SQLite the lock is on a file beside the database, `<database>-migration-lock`, which only migrators open. It stays
  and holds nothing. The folder has to be writable, as SQLite needs it anyway.
- On SQLite a migration that drops a table or builds one anew runs with the foreign keys off, and the whole schema is
  checked at its end. A row that pointed nowhere before is a `BrokenForeignKey` there too.
- `MigrationError` has what went wrong, `fault()`, and what had run before it, `moved()`, which stays. A command that
  meets a migration without a way back, or one that ran and is not in the list, is refused before it changes anything.
- The statements have no deadline. Give the `Migrator` a `Database` that is in no transaction, so not the one of
  `in_test_transaction`.

## Seeders

```rust
let seeders = Seeders::new(vec![Seeder::new("countries", seed_countries), Seeder::new("users", seed_users)])?;
seeders.run(&databases.database()).await?;
seeders.run_one(&databases.database(), "users").await?;
```

A `Seeder` is an async function of a `Database` under a name. `run` calls them in the order of the list and gives their
names, and `run_one` calls the one with the name. Nothing notes that one ran, so it runs again each time: let it write
what is missing alone, by `or_ignore`, or empty its tables first.

Each runs in a transaction, so one that fails leaves nothing, and those before it stay: `SeedError` names both. A seeder
with a `truncate` takes `outside_transaction()` on MySQL and MariaDB, where that statement ends the transaction. Each
call has the deadline of the `Database`, so give a long one `with_deadline(None)`.

## In a test

**With a database**, `in_test_transaction()` gives `Databases` whose every call runs in one transaction that is never
committed, on one connection for each name:

```rust
let databases = databases.in_test_transaction();
let application = build_application(&config, databases.clone());
```

So a test leaves nothing behind, and many of them run beside each other. What the application calls a transaction is a
savepoint there, and still acts as one: its work of `after_commit` runs at its commit. These things differ:

- An isolation level and `read_only` are without effect.
- Of two transactions that are open at the same time the later one has to end first.
- While a stream of `rows` or a `raw` connection is open, every other call is `ConnectionBusy`, since there is no
  second connection for it. Code that writes for each row it reads takes `chunks`, which leaves room for it here too.
- A call that is cut ends the transaction of the test, with all that ran before, and so does a change of the schema on
  MySQL and MariaDB.

**Without one**, `FakeDriver` answers what the test told it and keeps what it was asked:

```rust
let driver = FakeDriver::new(Dialect::Postgres);
driver.reply(Ok(Answer::of_rows(&["name"], vec![vec![Value::Text("Ada".to_string())]])?));
driver.reply_to("commit", Err(DriverError::new(FailureKind::SerializationFailure)));
let databases = Databases::open(&handle, &log, DatabaseSettings::new(ConnectionSettings::new(driver.clone())))?;
// … what is tested runs …
assert_eq!(driver.texts(), ["begin", "select \"name\" from \"users\"", "select 1", "commit"]);
```

A statement for which no reply is left is an error, so a test hears of one it did not expect. The steps of a transaction
succeed by themselves.

## What it tells

- `DatabaseSettings::on_call(hear)` tells a function of each call that went to a server, once it is over, as a
  `CallEvent`: the connection, the texts with their placeholders, how long it took, how many rows it gave or changed,
  the `FailureKind` where it failed, and the `SpanContext` of the request, below which a span of the call belongs. No
  event holds a value. A call whose client left is told too, as `Cancelled`.
- `slow_after(duration)` writes a warning into the log for each call that took longer, with the trace of its request.
  None is written unless it is set.

## For the package of a driver

The module `driver` holds what it implements: `Driver` connects, `Connection` runs, and `DriverError` says what went
wrong. Their docs say what each method owes. What they rest on:

- **A driver begins and ends no transaction by itself.** This package writes each step as a `Statement`, `begin` as
  `savepoint`, and the driver runs it as any other. It answers one question alone, `is_transaction_gone`: whether the
  server ended the transaction that began last by itself, at whichever statement since. Each driver has to answer it,
  since a wrong `false` lets the statements behind such an end stand for good.
- **`TransactionEffect::of` reads what the text of a statement does to a transaction**, for a driver whose client does
  not say whether one is open, which its `reset` may have to know. `FakeDriver` follows its transactions by the same, so
  a test meets the state that a server is in.
- **What a statement changed is 0 where it only reads.** A server such as PostgreSQL counts the rows of a query too, and
  the driver leaves that out.
- **A driver prepares and keeps statements beneath `run`**, within a bound of its own, so nothing above it asks for
  that.
- **A driver has no deadline and no pool.** This package holds the deadline of a call, drops its future, and has
  `canceller` cancel what still runs. `reset` has to be right after that, and after a cut at any place.
- **A `DriverError` has no way in for the words of a server**, which repeat values: its `detail` is a `&'static str`.
  The server gives its code, the name of a constraint, and the position in the text.
- The session is in UTC, and each value of a row is the case of `Value` that `rattlevel_query` names for the type of its
  column.
- `Database::raw` gives the connection beneath, and `RawConnection::as_any_mut` the type of the driver. A driver gives
  it out by a function of its own, such as for `copy` of PostgreSQL. `finish().await` gives it back.

The traits were weighed against three servers. MySQL ends a transaction by itself, which `is_transaction_gone` tells,
and gives the key of an insert in its answer. SQLite has no network and blocks its thread: each future may wait for a
thread of its own, and `begin immediate` takes its one lock to write at the begin, where a second writer waits. It ends
a transaction by itself too, at some errors such as a full disk, and says so when it is asked for its state. Its driver
gives an error of the code `SQLITE_BUSY` the kind `LockUnavailable`, for `attach` and for a pragma too, since the lock of
a migrator waits by it, and its `reset` detaches what was attached.

## For the packages built on it

- **A connection comes back as new or not at all.** After each use it is reset, in a task of its own and not in the time
  of the request: nobody can tell from a statement whether it left something in the session, such as a setting that
  holds a tenant. A call that was cut gets 100 ms to end, then a cancel. What takes more than 5 seconds is closed.
- An idle connection is checked before it is lent once it lay idle for more than a second.
- **A stream and a `raw` connection have a held connection for themselves.** Every other call on it is
  `ConnectionBusy` at once, in place of a wait for each other without end.
- A name of a connection is a type, as the name of a route is. What takes a list of names from an application gives the
  `NameFault` of `rattlevel_http`.
- `after_commit` is the place for a job or an event of a queue: it knows of each transaction, the one of a test too.

`Database`, `Databases`, the settings, `Transaction`, `RowStream`, `Chunks`, `RawConnection`, and `FakeDriver` hold
connections, tasks, or closures, so they are no values and have no comparison and no `Debug`. `Answer`, `Asked`, and
`FakeCall` hold floats, so their comparison is only loose. A `Debug` of these three shows no value of a statement or a
row. `Migrator`, `Migration`, `Steps`, `Seeder`, and `Seeders` hold connections or functions, so they are no values
either. `MigrationError`, `MigrationFault`, and `SeedError` can hold an `Error` of `rattlevel_http`, which has no
comparison, so they have none, and their `Debug` shows the text of their `Display`.

## Not here

- No driver: each is a package of its own.
- No models yet, and no commands of a console: a migrator and the seeders give values that such a command prints.
- No prepared statement that a program holds by hand: the driver keeps them.

## License

Apache License 2.0, see [LICENSE](LICENSE).

[rattlevel_query]: https://rattlebell.com/packages/rattlebell__rattlevel_query
[pool_async]: https://rattlebell.com/packages/rattlebell__pool_async
