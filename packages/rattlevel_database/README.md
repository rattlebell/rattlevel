# @rattlebell/rattlevel_database

Databases for the web framework rattlevel: it runs what [`rattlevel_query`][rattlevel_query] builds. It holds the
connections of an application, gives each request a `Database`, reads rows as types, and runs transactions. On top of
that it has models, which are structs that are rows of a table, answers lists in pages, checks an input against the
rows, and changes the schema by migrations. It opens no database and no socket: a driver is a package of its own, and
this one holds the traits it implements. There are [`rattlevel_postgres`][rattlevel_postgres] for PostgreSQL,
[`rattlevel_mysql`][rattlevel_mysql] for MySQL and MariaDB, and [`rattlevel_sqlite`][rattlevel_sqlite] for SQLite.

A public function is `#[total]` only where "What is proven" says so. Every other one is partial, even if that section
names it, and a `#[total]` caller cannot call it yet. Under 0.x a minor version may break the API.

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

// In the start of the application, with the driver of its database:
let settings = DatabaseSettings::new(ConnectionSettings::new(driver)).slow_after(Duration::from_millis(500));
let databases = Databases::open(&handle, &log, settings)?;
Application::new(Router::new().routes(define_routes))
    .services(Services::new().value(databases).scoped(Database::for_request))
    .on_stop(Databases::close)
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
| `paginate`, `simple_paginate`, `cursor_paginate` | a page as a response, see "Lists of pages" |
| `transaction`, `begin`, `after_commit` | see "Transactions" |
| `on(name)` | the `Database` on another connection |
| `with_deadline(..)` | the same with another deadline for each call |
| `with(value)`, `carried()` | the same with a value for the scopes of models, and the values it has, see "Scopes" |
| `with_events(events)`, `without_events()` | the same with those who hear of the models it writes, see "Events" |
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
  one that was added, and `None` where none was. It is for a key that the server makes: where the rows bring their own,
  take it from them, since of several such rows MySQL answers the last one's. An upsert that leaves its row as it was is
  `None` on MySQL.
- `run_all` on MySQL and MariaDB keeps what ran up to a change of the schema, which commits there.
- Each call has a deadline of 30 seconds, which `ConnectionSettings::deadline` and `with_deadline` set. It begins once
  the call has a connection, and holds for each portion of a stream. A call beyond it is cancelled on the server.

**What goes wrong** is a `DatabaseError`. `kind()` gives the `FailureKind` on which a program acts, such as
`UniqueViolation`, `ForeignKeyViolation`, `Deadlock`, or `ConnectionLost`, and `constraint()` the name of what was
violated, where the server tells it. By `?` in a handler it is a 500 whose text goes into the log and not to the client.
That text, `log_text()`, shows the statement with its placeholders, and never a value.

- **The fault stays behind the `Error` that `?` makes**, out of a model and a transaction too.
  `DatabaseError::of(&error)` gives it to a handler or a middleware that acts on its `kind()`.
- **It says whether another try makes sense**, by `retry()` and by the `Retry` of `rattlevel_app` behind that `Error`,
  which the worker of a queue reads. It is `Never` where the call itself is wrong, such as a statement that cannot be
  built or a row read as another type, so a job that ends in one fails at once. Everything else is `Later`, among it all
  that the server refused, and a `ConnectionLost` or a `TimedOut` too, after which nobody knows what the server kept.
- **It goes into no `Box<dyn Error>`**, since it has no `Display`: with one, `?` would keep its text alone. Where a
  `main` or a script gives a boxed error, take the text by `map_err(|error| error.log_text())?`.

This package calls code of the application: the hook of `on_call`, the closures of `transaction` and
`retry_transaction`, the work of `after_commit`, and what a type does as a `FromRow` or a `ToStatement`. A panic there
ends the process, with every other request in it, so give an `Err` in its place.

## Connections

The pool is [`pool_async`][pool_async], one for each address, whose `Limits` and `TakeError` this package gives on.
`read_limits(&env.prefixed("DATABASE"))` reads the limits from the variables, for the configuration of a driver.

- **More than one database**: `connection_names!` declares the names of the others as types, so a misspelled one does
  not compile. `DatabaseSettings::names::<AppConnections>()` holds the settings to them: a declared name without a
  connection is a fault of the start, and so is a connection that stands twice. `database.on(Reports)` goes to another
  one, and `database.connection()` tells the name of the one it is on.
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
  missing. `Databases::check()` in a hook of `on_start` asks each address, for one that is to fail instead, and gives a
  `ConnectionFault` for each that gives no connection.
- **`Databases::close` is a hook of the stop as it is.** It lends no connection from then on, on no address, and waits
  for each that is in use, as long as the stop has. The commands of a console run no hook of the stop, and their
  connections end with the process.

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
  a pause that doubles from 10 ms. Any other error ends it. What the closure does beside the database happens again. On
  a held connection that ended with an attempt there is no other, and the error is that of the attempt.
- **At repeatable read, the default of MariaDB, a row that another one changed since the first read of the transaction
  can be refused** where a statement locks or writes it: PostgreSQL does so, and MariaDB from 11.6 on. That is such a
  serialization failure, also out of a call of a model or of a search, and the next attempt sees the change.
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
  over then, and a further statement in it is `Ended`, in place of one that would run alone. Where the driver cannot say
  whether they did, a statement that went well is `TransactionUnclear`, and the transaction has ended with it. One that
  failed gives its own error.

## Lists of pages

```rust
/// 15 users, or as many as the client asks for, up to 100.
const PER_PAGE: PerPage = match PerPage::up_to(15, 100) {
    Ok(size) => size,
    Err(_) => panic!("the default is not from 1 to the max"),
};

async fn list_users(Service(database): Service<Database>, list: ListRequest) -> Result<Listing<ShownUser, Counted>> {
    let users = table(Users).order_by(Users::id());
    let list = list.keep(&["sort", "filter"]);
    Ok(database.paginate::<User>(users, PER_PAGE, &list).await?.map(show_user))
}
```

`ListRequest` takes the path and the parameters `page` and `cursor` out of the request. Three calls read a page for it,
each as a `Listing`, which is a response in JSON and a value to read:

| Call | Reads |
| --- | --- |
| `paginate(query, per_page, &list)` | the page and the count of all |
| `simple_paginate(query, per_page, &list)` | the page alone |
| `cursor_paginate(query, &keyset, per_page, &list)` | the page behind a row, as fast far behind as at the start |

- **The JSON** of each has `data`, `path`, `per_page`, `next_page_url`, and `prev_page_url`. `paginate` and
  `simple_paginate` add `current_page`, `first_page_url`, `from`, and `to`, the first with `last_page`, `last_page_url`,
  `links`, and `total`, the second with `current_page_url`. `cursor_paginate` adds `next_cursor` and `prev_cursor`.
- The query needs an order that tells each two rows apart, or one can stand on two pages. For a cursor the `Keyset` is
  that order, see "Pagination" of [`rattlevel_query`][rattlevel_query].
- The count and the rows are asked in one go on one connection.
- **What a client sends wrong is a 400** that names the parameter and not its value: a `page` that is no number from 1
  or lies beyond what a database counts, a parameter that stands twice, a token that is none for these keys, and more
  than 1000 parameters. A page behind the last one is an empty list. What is wrong with the query itself is a 500.
- **`map`** turns each item into what the client may see, and `try_map` does it by a call that can fail, such as one
  that opens an `Encrypted` field. `page()` gives the `Page` with its items, its number, and its
  total, and `next_url`, `previous_url`, `url_of`, and `page_links` the links.
- **The links repeat no parameter of the request but those that `keep` names**, so nothing that a client adds unasked
  goes on from page to page. `keep(&["filter"])` keeps `filter[city]` too.
- **`per_page`** is a number of the program, or a `PerPage::up_to(default, max)`, by which the parameter `per_page`
  chooses it. One above `max` is a 400 and is not cut to it, so nobody takes a short page for the last one. The links
  repeat it. A plain number is taken as it is, so with a 0 each page is a 500.
- **The `default` of `up_to` is from 1 to `max`**, or else `up_to` gives a `DatabaseError::UnfitPageSize`, for a `max`
  of 0 always. In a constant, as above, the compiler finds it: the program does not build, and no request meets the
  `panic!`. Where the numbers come from the configuration, call `up_to` at the start, such as in the function that makes
  a service. By `?` in a handler the fault is a 500, since the client did nothing wrong.
- **Each `PerPage` carries the proof that its default fits**, and for one in a constant of your program, `bell check`
  asks your program for that proof. The default tactic finds it: `bell prove --default-tactic` writes the tactic into
  `proofs/Lib.antt` of the program. `bell build` asks for no proof.
- **`links`** holds the first page, the last one, and two on each side of the current one, each as
  `{"active":false,"page":3,"url":"/users?page=3"}`. Where pages are left out stands one entry whose `page` and `url`
  are null. They are nine at most. No entry has a label: how a number, a gap, or a word such as "Next" looks is up to
  the page that shows it, in the language of its reader.

Each link is a path with its query and names no host, since the host of a request is the word of a client. A browser
needs none. For a mail or a feed, `Urls` of `rattlevel_http` puts the site in front that `Router::site` was given:

```rust
let next = listing.next_url().map(|path| urls.absolute(path)).transpose()?;
```

For work on all rows of a query there is `chunks`, which reads them by the same keys and needs no request.

## Models

A model is a struct that is a row of a table. Its columns are named once, in the struct, and every statement takes them
from there. It is a plain value, which knows no connection and none of its changes. So each call that asks the database
takes a `&Database`, and runs in a transaction as it stands.

### Declaring a model

```rust
use rattlebell__datetime::DateTime;
use rattlebell__rattlevel_database::Model;
use rattlebell__rattlevel_query::Uuid;

#[derive(Debug, Clone, Model)]
#[database(table = "posts")]
pub struct Post {
    #[database(key)]
    pub id: Uuid,
    pub user_id: i64,
    pub slug: String,
    #[database(rename = "headline")]
    pub title: String,
    pub body: Option<String>,
    pub votes: i64,
    #[database(created)]
    pub created_at: DateTime,
    #[database(updated)]
    pub updated_at: DateTime,
    #[database(deleted)]
    pub deleted_at: Option<DateTime>,
}
```

Each field is a column and becomes a function that gives it: `Post::title()` is an `Expr<String>`, as a column of
`table!` is. A misspelled column does not compile, and neither does a value of another type.

| In `#[database(..)]` | On | Says |
| --- | --- | --- |
| `table = "posts"` | the struct | the table. Every model names it |
| `scopes(OfTenant)` | the struct | the conditions that hold for every query, see "Scopes" |
| `events = PostEvent`, and `after_commit` behind it | the struct | the event that tells of each write, see "Events" |
| `key` | a field of a type below | which column tells a row from every other one |
| `created` | a `DateTime` or an `Option` of it | the program writes the time with the first write of a row |
| `updated` | the same | the program writes the time with each write of a row |
| `deleted` | an `Option<DateTime>` | a deleted row stays and holds the time, see "Deleted rows" |
| `rename = "headline"` | a field | the name of the column, where it is not that of the field |

- **The type of the key says who makes it**: the server for `i32`, `i64`, and `u64`, the program for a `Uuid`, of
  version 7, and a `Ulid`, and the caller for a `String`. There is no key of several columns.
- The times come from the clock of the machine. A time and a key that the caller names win over those of the program.
- A row is read by the columns of the struct and never by `*`, so the table may have others.
- A struct without a `key` is a `TableRow` and no `Model`, such as the row of a table between two others.
  `ModelQuery::<PostTag>::new()` reads, changes, and deletes such rows, and
  `database.run(&table(PostTag::table()).insert([row]))` writes a new one.

The derive takes a struct with named fields and no type parameters, each field a column. For any other form, such as a
field of two columns, write what it writes. `table!` gives the columns:

```rust
use rattlebell__rattlevel_database::{KeyOrigin, Model, ModelKey, Moment, NoEvents, ScopeEntry, Stamps, TableRow};

table! { pub struct Prices("prices") { id: i64, amount: i64, currency: String } }

#[derive(Debug, Clone)]
pub struct Price {
    pub id: i64,
    pub cost: Money,
}

impl Table for Price {
    fn table() -> Name {
        Prices::table()
    }

    fn columns() -> Vec<Expr> {
        Prices::columns()
    }
}

impl FromRow for Price {
    fn from_row(row: &Row) -> Result<Price, RowError> {
        Ok(Price { id: row.get("id")?, cost: Money { amount: row.get("amount")?, currency: row.get("currency")? } })
    }
}

impl TableRow for Price {
    // The value of each of the columns, by which an update finds what differs.
    fn value_of(&self, column: &str) -> Option<Result<Value, BuildError>> {
        match column {
            "id" => Some(self.id.to_value()),
            "amount" => Some(self.cost.amount.to_value()),
            "currency" => Some(self.cost.currency.to_value()),
            _ => None,
        }
    }

    // `ScopeEntry::of::<Price, OfTenant>()` for each scope.
    fn scopes() -> Vec<ScopeEntry> {
        Vec::new()
    }

    // `.created(..)`, `.updated(..)`, and `.deleted(..)` name the columns of the times. The last one alone has a deleted
    // row stay in its table.
    fn stamps() -> Stamps {
        Stamps::default()
    }

    fn new_key(moment: &Moment) -> Option<(Expr, KeyOrigin)> {
        Some((Prices::id().as_type(), i64::origin(moment)))
    }

    fn type_name() -> &'static str {
        "Price"
    }
}

impl Model for Price {
    type Key = i64;
    type Event = NoEvents;

    fn key_column() -> Expr<i64> {
        Prices::id()
    }

    fn key(&self) -> i64 {
        self.id
    }
}
```

One with a column `deleted` among its `Stamps` implements `SoftDelete` too, whose `deleted_at` gives the time of a row.
That brings the calls of "Deleted rows" to it.

### Reading and writing

```rust
let post = Post::find_or_404(&database, id).await?;
let popular = Post::query()
    .filter(Post::votes().gt(10))
    .order_by(Post::created_at().desc())
    .limit(20)
    .all(&database)
    .await?;

let row = [Post::user_id().set(7), Post::slug().set("new"), Post::title().set("New"), Post::votes().set(0)];
let post = Post::create(&database, row).await?;
let post = post.update(&database, Post::title().set("Newer")).await?;
let post = post.increment(&database, Post::votes(), 1).await?;
let mut edit = post.edit();
edit.title.push('!');
let post = edit.save(&database).await?;
post.delete(&database).await?;
```

A query is a value, and nothing runs before its last call, which takes the `Database`. Each write of one row but a
delete gives the row as it is stored.

| Call | Asks | Scopes | Writes `updated` |
| --- | --- | --- | --- |
| `find`, `find_or_404`, `find_many` | a query by the key, `find_many` several for a long list | hold | |
| `query()` and then `all`, `first`, `one`, `exists`, `count`, `value`, `column`, `aggregate` | one query | hold | |
| `fresh` | a query by the key | do not hold | |
| `create` | an insert | give nothing | yes |
| `update`, `edit()` and then `save` | an update of the columns that differ, and nothing where none does | do not hold | yes |
| `increment`, `decrement` | an update in which the database counts | do not hold | yes |
| `delete`, `restore` | an update of the mark `deleted`; without the mark, `delete` removes the row | do not hold | yes |
| `delete_for_good` | a delete | do not hold | |
| `first_or_create` | a query, and where it finds none an insert | hold for the query | for a new row |
| `update_or_create` | the same, and the update of a row it found | hold for the query | yes |
| `insert_all`, `upsert` | inserts, as few as the parameters allow, all or none | give nothing | yes |
| `query()` and then `update`, `increment`, `decrement`, `delete`, `restore` | one statement for all rows | hold | yes |
| `query()` and then `delete_for_good` | one delete | hold | |

- **A write of one row goes by its key alone**, since whoever has the row has found it. Where the row is gone, that is
  a 404, but for `delete` and `delete_for_good`, which wanted no more.
- MySQL gives no row back, and MariaDB none for an update. There the row is read again in the same transaction, behind
  an update with a lock, so that it is the latest one.
- **`update` compares with the row in your hand** and not with the stored one: a change to a value that it has already
  writes nothing, whatever another request wrote since. `fresh` reads the row again.
- **The writes by a query, `insert_all`, and `upsert` read no row.** They give a count.
- `change(|query| ..)` reaches whatever else a `Query` of [`rattlevel_query`][rattlevel_query] can do, and
  `to_query(&database)` gives that query with its scopes, such as for a condition of another one.

**`first_or_create` rests on a unique index** over the columns it looks by. Two requests can both find nothing. The
index then refuses the later insert, and that call finds the row of the earlier one. Without the index there are two
rows. The insert has a savepoint of its own, so a transaction around the call goes on. But a transaction at repeatable
read, the default of MySQL, sees nothing that was committed after its first read. There the call cannot find the row of
the other one, and gives the violation of the index as its error. Call it outside of such a transaction, or begin that
one at `IsolationLevel::ReadCommitted`.

**`upsert(&database, rows, unique, changed)`** inserts rows, and gives the `changed` columns of a row that is there
already their new values. Four things to know:

- The count is that of the server, and MySQL and MariaDB count a row that they changed twice.
- MySQL and MariaDB go by any unique index of the table, the key too, whatever `unique` names.
- No scope holds. So the unique index of a table with tenants has to hold the tenant, or one of them writes into the row
  of another.
- A row that was deleted softly gets the values and stays deleted.

### What a request may set

```rust
#[derive(Deserialize, IntoAssignments)]
#[database(columns = Post)]
struct EditPost {
    title: String,
    body: Option<String>,
    #[database(optional)]
    slug: Option<String>,
}

async fn edit_post(
    Service(database): Service<Database>,
    Found(post): Found<Post>,
    Json(edit): Json<EditPost>,
) -> Result<Json<PostView>> {
    Ok(Json(show(post.update(&database, edit).await?)))
}
```

**Nothing guards against mass assignment, because nothing is assigned but the fields of a struct of its own.** A client
that sends `votes` here changes nothing, since `EditPost` has no such field. A model itself is nothing to insert, so one
that was read from a request cannot be written by accident.

- **A plain `Option` writes NULL for `None`.** A client that leaves out `body` empties the column.
- With `#[database(optional)]` a `None` leaves the column as it is. An `Option<Option<T>>` with it tells the two apart:
  `Some(None)` is NULL.
- Each field is held to a column of the model by its name and its type, else it does not compile.

**A model is no response either.** It has no `Serialize`, so no column that is added later reaches a client by itself. A
type of its own names what a client gets:

```rust
#[derive(Serialize)]
struct PostView {
    title: String,
    body: Option<String>,
}

fn show(post: Post) -> PostView {
    PostView { title: post.title, body: post.body }
}
```

### Deleted rows

With the mark `deleted` a deleted row stays in its table and holds the time, which `deleted_at()` of `SoftDelete` gives
to code over any such model. Every query leaves it out:

```rust
let bin = Post::query().only_deleted().all(&database).await?;
let all = Post::query().with_deleted().count(&database).await?;
let post = post.restore(&database).await?;
post.delete_for_good(&database).await?;
```

Where two requests delete one row by `Model::delete`, the later one changes nothing and is no error, so the row keeps
the time of the first.

**A unique index counts the deleted rows too**, so the slug of a deleted post stays taken. Where it is to be free again,
the index has to leave them out. PostgreSQL and SQLite have an index over a part of the rows for that:

```sql
create unique index posts_slug_unique on posts (slug) where deleted_at is null
```

MySQL and MariaDB have none. There a generated column that is NULL for a deleted row does it, since a unique index lets
rows with a NULL stand beside each other. The model needs no field for it:

```rust
alter("posts")
    .add(small_integer("is_there").nullable().generated_stored(sql!("case when deleted_at is null then 1 end")))
    .add(unique(["slug", "is_there"]))
```

A `restore` whose value was taken meanwhile is refused by the index.

### Scopes

A condition that a caller asks for is a function, `fn popular(posts: ModelQuery<Post>) -> ModelQuery<Post>`. One that
always holds is a type with the trait `Scope`, which the model names:

```rust
#[derive(Debug, Clone, Model)]
#[database(table = "invoices", scopes(OfTenant))]
pub struct Invoice {
    #[database(key)]
    pub id: i64,
    pub tenant_id: i64,
    pub total: i64,
}

#[derive(Clone)]
pub struct Tenant {
    pub id: i64,
}

pub struct OfTenant;

impl Scope<Invoice> for OfTenant {
    fn condition(carried: &Carried) -> Result<Expr<bool>> {
        Ok(Invoice::tenant_id().eq(carried.get::<Tenant>()?.id))
    }
}

let database = database.with(Tenant { id: 5 });
let invoices = Invoice::query().filter(Invoice::total().gt(100)).all(&database).await?;
let of_every_tenant = Invoice::query().without::<OfTenant>().count(&database).await?;
```

- **`with(value)` gives a `Database` that carries the value**, one of each type, into its transactions too. The one it
  was called on stays without.
- **A scope whose value is missing is an error**, and nothing is asked. It is never a query over every tenant.
- A scope holds whatever the query says beside it, a choice by `|` included, until `without` names it.
- **`create`, `insert_all`, and `upsert` take nothing from a scope.** The caller names the tenant as every other
  column. One that is forgotten is refused by the database, where the column takes no NULL and has no default.

So that each handler gets a `Database` with its tenant, put a factory of your own in the place of
`Database::for_request`. Here a middleware has put the `Tenant` into the extensions of the request:

```rust
async fn database_of_tenant(
    databases: Databases,
    log: Log,
    context: Context,
    events: Events,
    parts: RequestParts,
) -> Result<Database> {
    let database = Database::for_request(databases, log, context, events).await?;
    Ok(match parts.extensions().get::<Tenant>() {
        Some(tenant) => database.with(tenant.clone()),
        None => database,
    })
}

let services = Services::new().value(databases).scoped(database_of_tenant);
```

### Relationships

What the rows of one model have to do with those of another is a function of the model:

```rust
impl Post {
    pub fn author() -> BelongsTo<Post, User> {
        belongs_to(Post::user_id())
    }

    pub fn comments() -> HasMany<Post, Comment> {
        has_many(Comment::post_id())
    }

    pub fn tags() -> ManyToMany<Post, Tag, PostTag> {
        many_to_many(PostTag::post_id(), PostTag::tag_id())
    }
}

let posts = Post::query().with((Post::author(), Post::comments())).limit(20).all(&database).await?;
for (post, (author, comments)) in &posts {
    …
}
```

**Nothing loads by itself.** A model has no field for what is related to it, so one that nobody loaded does not
compile. `with` asks once for each relationship, however many rows there are, and gives each row beside what it loaded.
A tuple takes up to eight of them.

| Made by | A row gets | Its rows hold |
| --- | --- | --- |
| `has_many(Comment::post_id())` | `Vec<Comment>` | the related row the key of the parent |
| `has_one(..)` | `Option<Comment>`, with an order the first of many | the same |
| `belongs_to(Post::user_id())` | `Option<User>`; with `required()` a `User`, and an error where there is none | the row itself the key of the related one |
| `many_to_many(PostTag::post_id(), PostTag::tag_id())` | `Vec<(Tag, PostTag)>` | the table between holds both keys |
| `through::<Post>().has_many(Post::user_id(), Comment::post_id())`, or `has_one` | as above | the related row the key of a `Post`, and that one the key of the parent |
| `belongs_to_kind(..)` | `Option` of an enum of models, see below | the row itself a kind and a key |

A column whose type is not that of the key it stands for does not compile.

- **Whatever narrows a relationship adds to it**: `filter`, `order_by`, `limit`, `without`, `with_deleted`, and `with`
  for what is related to the related rows. `Post::comments().order_by(Comment::id().desc()).limit(3)` gives each post
  its three last comments, and not three over all posts. Of two limits the smaller one holds.
- The scopes of the related model hold, and those of a table between. So a deleted comment is left out, and so are the
  comments of a deleted post on the way from a user.
- `load(&database, posts, Post::comments())` does the same for rows that are there already.
- **`Post::comments().of(&post)` is the query for one parent**, with every call that a query of a model has. That of a
  `has_one` with an order is the query of the first row alone, for `update` and `delete` too, which PostgreSQL and
  SQLite refuse with an order.
- `Post::comments().create(&database, &post, Comment::text().set("Well said"))` writes a row with the key of the parent.
  Only a relationship whose related rows hold that key has `create`. So `belongs_to` and `many_to_many` have none, and
  neither has one by `through`, whose types are `HasManyThrough` and `HasOneThrough`.
- Rows, numbers, and limits go to the parent whose key has the same bytes. `of` and `exists` leave the comparison of a
  text to the server and the collation of its column, so that an index can serve.
- A query in a loop stays possible, since `of(&post).all(&database)` is one. But it is there to be read.

**Numbers in place of rows.** `count()` loads how many related rows there are, and `aggregate` a sum, a minimum, or
another aggregate over them, which is `None` where there are none:

```rust
let comments = Post::comments();
let numbers = (comments.clone().count(), comments.aggregate(Comment::votes().sum()));
let posts = Post::query().with(numbers).all(&database).await?;
```

A number is over all related rows, also for `has_one`, which gives one of them. So one over a relationship with a
`limit` is an error.

**A condition over related rows.** `exists()` goes into `filter`, and `!`, `&`, and `|` join it with any other:

```rust
let liked = Post::query().filter(Post::comments().filter(Comment::votes().gt(3)).exists());
let quiet = Post::query().filter(!Post::comments().exists() | Post::votes().lt(1));
```

A loop that adds to such a condition by `&` or by `|` makes it longer and not deeper. One that nests deeper than 256
levels, by `!`, by `&` and `|` in turns, or by `exists()` within `exists()`, is the error `BuildError::TooDeep` of the
call.

**The links of many to many** are written by the relationship, each call in one transaction:

```rust
let synced = Post::tags().sync(&database, &post, [rattle, web]).await?;
Post::tags().attach_with(&database, &post, [(news, PostTag::position().set(1))]).await?;
```

| Call | Leaves |
| --- | --- |
| `attach`, `attach_with` | these links beside those that were there |
| `detach` | every link but these |
| `toggle` | those of these that were missing, and not the others of them |
| `sync`, `sync_with` | these links alone. With no key it takes all of them away |

- **They write links and never a row of the related model.** All but `detach`, which counts, give a `Synced` with the
  keys they attached, detached, and updated.
- `attach_with` and `sync_with` write columns of the table between too, and change a link that is there only where a
  value differs.
- **A unique index over both columns belongs on the table.** Each call locks the row of its parent first, so calls from
  one side wait for one another. Two from both sides, a post that gets a tag and the tag that gets the post, lock
  different rows, and the index is what holds the pair: the later call finds the link of the other one. Without the
  index the pair can stand twice. Within a transaction at repeatable read a later `attach` cannot see that link, and
  gives the violation as its error, as `first_or_create` does.
- **Within a transaction at repeatable read** `sync`, `detach`, and `toggle` lock the links on MySQL and MariaDB, and so
  see the latest ones. `attach` locks those it finds, and so sees that one is gone. MariaDB from 11.6 on gives an error
  in place of a link that changed since the first read, and ends the transaction. On PostgreSQL `attach` can take a link
  that is gone for one that is there, the others miss a new one, and none says so: leave the transaction at
  `IsolationLevel::ReadCommitted`, the default there.
- On MySQL and MariaDB a foreign key locks the rows it names too, so two calls from both sides can end in a deadlock,
  as can two that lock their links. `retry_transaction` calls anew after one, and after that error of MariaDB too.
- **Outside of a transaction each call runs in one of its own, at `IsolationLevel::ReadCommitted`**, whatever the server
  has as its default. So it never meets that error, and the later of two calls finds the link of the other one.
- **A key from a request is not looked up.** A foreign key refuses one that is no row, but knows no scope. So read the
  keys by `Tag::find_many` first where a client may not see every tag.
- A relationship that `filter` or `limit` narrowed writes no links, and says so by an error: whether a link that it does
  not show is to go would be a guess.

**A parent of several kinds.** The enum of the models and the one of their names are declared together:

```rust
kinds! {
    /// What a comment can stand under.
    #[derive(Debug)]
    pub enum Subject by SubjectKind {
        Post(Post) = "post",
        Video(Video) = "video",
    }
}

impl Comment {
    pub fn subject() -> BelongsToKind<Comment, SubjectKind> {
        belongs_to_kind(Comment::subject_type(), Comment::subject_id())
    }
}

impl Video {
    pub fn comments() -> HasMany<Video, Comment> {
        has_many_as(Comment::subject_type(), Comment::subject_id())
    }
}
```

`subject_type` is a field of the type `SubjectKind`. **The names stand in the rows for good**, and renaming a struct
changes none of them. A name that is not declared is an error of the row, and never the name of a type. All models of
one enum have one type of key. No foreign key can hold such a column, so what deletes a video has to see to its
comments.

A type of your own with the trait `Related` loads something else beside the rows, such as what another service knows of
them, and goes into `with` as a relationship does.

### Events

With `events = PostEvent` on the struct a model tells the listeners of the application what happens to its rows:

```rust
#[derive(Debug, Clone, Model)]
#[database(table = "posts", events = PostEvent)]
pub struct Post {
    …
}

async fn guard_posts(PostEvent(event): PostEvent) -> Result<()> {
    match event {
        ModelEvent::Deleting(post) if post.votes > 100 => Err(Error::of(Status::CONFLICT)),
        _ => Ok(()),
    }
}

Application::new(Router::new().routes(define_routes))
    .services(Services::new().value(databases).scoped(Database::for_request))
    .listeners(Listeners::new().on(guard_posts))
```

The derive declares `pub struct PostEvent(pub ModelEvent<Post>)`, a type of its own for each model.

| Write | Told before it | Told once it is written |
| --- | --- | --- |
| `create`, and a new row of `first_or_create`, `update_or_create`, or a factory | `Creating`, the values | `Created`, the row |
| `update`, `save`, `increment`, `decrement`, and the update of `update_or_create` | `Updating`, the row and the values | `Updated`, the row before and after |
| `delete`, `delete_for_good` | `Deleting`, the row | `Deleted`, the row |
| `restore` | | `Restored`, the row |
| a write by a query, `insert_all`, `upsert`, and the links of many to many | | |

- **An `Err` of a listener refuses the write**, and goes to whoever called it. Each write with events has a transaction,
  a savepoint within one, so an `Err` behind the statement takes the row back too. A listener that stands in the list by
  `on_or_log` refuses nothing.
- **`events = PostEvent, after_commit`** has the listeners hear of a written row once the outermost transaction is
  committed, and never where it rolls back. Their `Err` goes into the log. This is the place for a mail, a job, and
  whatever reads the row. What stands before a write is told before it all the same.
- **A listener stands outside of the transaction.** It takes `Databases`, and never the `Database` of the request. So it
  asks on a connection of its own, which sees no change before the commit, and waits until its deadline where it writes
  to a row that the transaction holds. What has to stand or fall with the write belongs beside it, in one `transaction`.
- **The writes in the last row tell nothing**, since they read no model. Where each row has to be told, read the rows by
  `chunks` and write them one by one.
- An update without a value that differs writes nothing and tells nothing, and a delete whose row is gone, or was
  deleted softly before, tells no `Deleted`.
- `Database::for_request` brings the listeners of the application. Any other `Database`, such as that of a tick or of a
  job, gets them by `with_events(events)`, or writes in silence by `without_events()`, such as for an import. **A model
  with events on a `Database` with neither is the error `DatabaseError::NoListeners`**, since nobody would notice that
  the listeners are missing.
- In a test `Application::record_events(&recorder)` keeps what was told, and no listener runs.

### Encrypted values

An `Encrypted<T>` is a `T` that its column holds as an encrypted text. This package has no cryptography: the
application gives a `Cipher`, whose doc shows one over the `AppKeys` of `rattlevel_auth`.

```rust
#[derive(Debug, Clone, Model)]
#[database(table = "users")]
pub struct User {
    #[database(key)]
    pub id: i64,
    pub phone: Option<Encrypted<String>>,
}

let phone = Encrypted::seal(&cipher, User::phone(), &number)?;
let user = user.update(&database, User::phone().set(phone)).await?;
let number: Option<String> = user.phone.map(|phone| phone.open(&cipher, User::phone())).transpose()?;
```

- The value is in the clear only where the program calls `open`. The `Debug` of a model shows `Encrypted(..)`.
- **The text belongs to its column**, `users.phone`, and opens in no other. So encrypt the values anew when the table or
  the column gets another name.
- The same value gives another text each time. So the database can neither find nor order by it, no unique index holds,
  and an `update` always writes a value that was sealed anew.
- **It has no comparison**, so a model with such a field derives no `PartialEq`.
- The text is longer than the value: make the column a `text`.

### A model from the path

```rust
// routes.get("/posts/{post}", show_post);
async fn show_post(Found(post): Found<Post>) -> Json<PostView> {
    Json(show(post))
}
```

`Found<Post>` reads the parameter with the name of the struct, `{post}`, or `{blog_post}` for a `BlogPost`, and finds
the row by its key with every scope. A missing row, a deleted one, one of another tenant, and a text that is no key are
the same 404. **It says that the row is there and not that the client may see it.** That is up to a scope or to the
handler.

A type of your own with the trait `PathModel` names another parameter and another column:

```rust
pub struct PostBySlug;

impl PathModel for PostBySlug {
    type Model = Post;

    fn parameter() -> String {
        "slug".to_string()
    }

    fn condition(text: &str) -> Option<Expr<bool>> {
        Some(Post::slug().eq(text.to_string()))
    }
}

// routes.get("/articles/{slug}", read_article);
async fn read_article(Found(post): Found<PostBySlug>) -> Json<PostView> { … }
```

`FoundIn` reads two of them, the second within the first, so that a comment of another post is a 404 as well:

```rust
impl ChildOf<Post> for Comment {
    fn within(post: &Post) -> ModelQuery<Comment> {
        Post::comments().of(post)
    }
}

// routes.get("/posts/{post}/comments/{comment}", show_comment);
async fn show_comment(FoundIn(post, comment): FoundIn<Post, Comment>) -> Json<CommentView> { … }
```

A route without the parameter, two models of a `FoundIn` with one parameter, and an application without a
`Service<Database>` are faults of the start.

### Pages of models

`paginate`, `simple_paginate`, `cursor_paginate`, and `chunks` stand on the query of a model too, and each gives the
rows with what `with` loads. `chunks` gives a `ModelChunks`, which loads once for each portion. `map` turns each model
into what the client gets, without which a `Listing` of models is no response:

```rust
async fn list_posts(Service(database): Service<Database>, list: ListRequest) -> Result<Listing<PostView, Counted>> {
    let posts = Post::query().order_by((Post::created_at().desc(), Post::id()));
    Ok(posts.paginate(&database, 20, &list).await?.map(show))
}
```

The key stands last in the order, since two posts can have one time. With `with` before it, each item of the page is a
row beside what was loaded for it. All else is as "Lists of pages" says.

### Users who sign in

`users!` makes a model the users of [`rattlevel_auth`][rattlevel_auth]:

```rust
use rattlebell__rattlevel_database::{users, Model};

#[derive(Clone, Model)]
#[database(table = "members")]
pub struct Member {
    #[database(key)]
    pub id: i64,
    pub email: String,
    pub password_hash: Option<String>,
    pub stamp: String,
}

users! { pub struct Members of Member by email; }

let services = services.value(databases).single(Members::open);
```

`Members` is then the service that `Guard<Members>` and `Auth<Members>` ask, and `SignedIn<Member>` gives the user.

- **The struct needs a key and the fields `password_hash`, an `Option<String>`, and `stamp`, a `String`.** Where one is
  missing the compiler names it at the `users!`. A `rename` gives the column another name.
- **The column behind `by` holds the `sign_in_name` of the name**, that function of `rattlevel_auth`: small letters
  without blanks around them. The name that somebody types is looked up so, whatever the case it came in. Store what the
  function gives, or nobody finds the user, and give the column a unique index.
- **The name is the same byte for byte**, also where the collation of the column takes two for one, as the default one
  of MySQL and MariaDB does with and without an accent. Else each spelling of a name would have tries of its own.
- **A change of the credentials is one `UPDATE`**, which writes nothing where another one came first.
- **The kind of the users has the name of the table**, at most 32 small letters, digits, and underscores, or the
  application does not start. It stands in each session, so another name of the table signs everybody out.
- Every scope holds. So a user who is deleted softly is signed out, and does not sign in.
- It asks the default connection, and there the writer alone: a copy that is a moment behind would sign out whoever has
  just joined or has a new password. So each request of somebody who is signed in asks the writer once.
- `users!` works in a program and not in a library.

## Rules for an input

The module `rules` holds two rules for `input!` that ask the database, behind `then`:

```rust
use rattlebell__rattlevel_database::rules::{exists, holds, unique};

input! {
    pub struct EditUser by may_edit {
        pub email: String = [required, email] then [
            holds(unique(Users::email()).except_in_path(Users::id(), "id")),
        ],
        pub team: i64 = [] then [holds(exists(Teams::id()).filter(Teams::is_open().eq(true)))],
        pub tags: Vec<i64> = [max_length(20)] then [exists(Tags::id()) => "One of the tags is gone."],
    }
}
```

- `unique(column)` refuses a value that a row has already, and `exists(column)` one that no row has. The column is a
  typed one, or `col("users.email")` by the names of the table and the column.
- `filter(condition)` counts only the rows that meet a condition of `rattlevel_query`.
- **No scope holds**, since a rule knows the column and no model. So the rows of every tenant count, and deleted ones
  too, unless `filter` leaves them out.
- `except_in_path(column, "id")` leaves out the row whose key is the parameter of the path, so that the row that is
  edited may keep its value. `except(column, key)` takes the key as a value, such as that of another field by
  `id.value()`. A client that sends the key chooses there which row does not count.
- `input!` takes a rule as a name with its arguments, so one with a call behind it stands in `holds(..)`.
- **A list is one question** for all its items, and each that is refused has a fault at its place, such as `tags[2]`.
  Put a `max_length` before it, which bounds the work. A list too long for one statement takes several, in one go.
- Whether two values are the same is up to the database, by the collation of the column. NULL passes both rules.
- A value that the database cannot hold, such as an integer beyond an `i64` on SQLite, is in no row, and a client that
  sends one gets the answer of the rule. As a key of `except` or `except_in_path` it leaves out no row, and with one in
  the condition of `filter` no row counts.
- The faults have the names `unique` and `exists`, for `Messages`.
- They ask the `Service<Database>` of the request, on its default connection. An application without that service does
  not start, and neither does one whose path lacks the parameter of `except_in_path`.
- **They read from the writer.** A copy that is a moment behind would call a value free that was just taken, and would
  not find a row that was just written. The later reads of the request go there too, so it finds what the rule saw.

**A rule tells a person what is wrong, and a unique index is what holds.** Two requests can ask at the same time and
both hear that the value is free. So give the column a unique index, and answer the insert that lost as the rule does:

```rust
let created = User::create(&database, new_user).await;
let user = created.map_err(|error| refuse_taken(error, "users_email_unique", "email"))?;
```

`rules::refuse_taken` turns the violation of that one unique constraint into the 422 of the field, and gives every other
error back as it is. The name of the key stands without its table, on MySQL too. The error of a `Database` takes an
`into()` before it: `refuse_taken(error.into(), ..)`.

`rules::taken()` and `rules::unknown()` are the two faults, the second one for a foreign key whose row went away, which
`DatabaseError::of(&error)` tells by its `kind()` and its `constraint()`.

## Migrations

The module `migrations` changes the schema step by step, each step once on every database.

```rust
use rattlebell__rattlevel_database::migrations::{self, Migration, Steps};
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

fn list_migrations() -> Vec<Migration> {
    vec![
        Migration::new("2026_12_24_create_users", create_users, drop_users),
        Migration::one_way("2026_12_27_add_slugs", add_slugs),
    ]
}

// In the start of the application, whose console has the commands then:
application.commands(Commands::new().join(migrations::commands(list_migrations, list_seeders)))
```

`migrations::commands` takes the two lists as functions, that of the migrations and that of the [seeders](#seeders), and
the service `Databases` of the application, on whose default connection its commands work:

| Command of the console | Does |
| --- | --- |
| `migrate` | runs what did not run yet, and shows each migration with its batch and how long it took |
| `migrate:status` | shows where each migration stands |
| `migrate:rollback [--steps N]` | takes back the last batch, or the last `N` |
| `migrate:fresh [--force]` | drops all that the database holds, and runs all |
| `seed [NAME]` | runs the seeders, or the one of the name |

- **`migrate:fresh` asks before it drops**, and drops nothing without a yes: it fails then, so that no script goes on as
  if the database was empty. Where nobody can answer, it takes `--force`.
- `migrate:rollback` and `seed` ask nothing. They say in a line what they are about to do, and do it.
- A migration that fails ends the command with an error, behind the list of those that ran before it and stay.
- With `--json` the tables of the migrations are JSON on the standard output, and the lines go to the standard error.
- A seeder of the command gets a `Database` without events, so one that writes a model with events says by `with_events`
  or `without_events` who hears of it.

A `Migrator` does the same for a program, over any connection and with more commands. It gives values and prints
nothing:

```rust
let migrator = Migrator::new(databases.database(), list_migrations())?;
let moved = migrator.run(MigrationCommand::Run).await?;
```

- **The list is the order.** Nothing finds a migration by itself, and a name that is empty, stands there twice, or has
  more than 255 characters is a fault of `Migrator::new`, which gives all of them at once. A new one goes to the end. A
  name never changes once it ran anywhere.
- `up` and `down` only write down what is to happen: `change` takes a change of the schema, `run` a statement, and
  `work` an async function that reads before it writes. So a preview calls them too. `one_way` has no `down`.
- `Migrator::run` gives the migrations it moved, with their direction and batch.

| `MigrationCommand` | Does |
| --- | --- |
| `Run` | what did not run yet, as one batch |
| `RunStepwise` | the same, each in a batch of its own |
| `RollBack(RollBack::LastBatch)`, `Steps(n)`, `Batch(n)` | takes back the last batch, the last `n`, or the batch `n` |
| `Reset` | takes back all |
| `Refresh` | takes back all and runs all |
| `Fresh` | drops all that the database holds, whoever made it, and runs all |

- **`Fresh` drops** every table, view, sequence, type, routine, and event in the schema of the connection, on PostgreSQL
  in every schema on the search path. It drops all of it or nothing on PostgreSQL and SQLite. On MySQL and MariaDB each
  drop stands by itself, and the record goes first: a `Fresh` that stops there leaves some of the tables and no record,
  so the next command has to be a `Fresh` too. On PostgreSQL whatever rests on one of them or on the record goes too,
  also in another schema, such as a view or the column of a type. What stays is an extension with all that belongs to
  it, each schema itself, and what else lies in one that is not on the search path. A migration that makes something
  there has to clear it away itself first, such as by `drop schema if exists audit cascade`.
- A migration that ran and is not in the list counts as the last of its batch, so a command that takes back the last one
  meets it first. `Batch(n)` of a number that no migration ran in takes back none, and is no fault.
- `status()` says of each migration whether it ran and in which batch, is pending, is pending while one further down the
  list ran, or ran and is not in the list. `preview(command)` gives the statements that a command would run. Both take
  no lock and only read, also on a database without a record.
- On SQLite a preview has `PlannedStep::DependsOnTable` for a table that is built anew after a step that may have
  changed it, since the statements follow from the table as it is by then.
- **The record** is the table `migrations` with the columns `migration` and `batch`, or the one of `Migrator::table`,
  whose name can have a schema that is there already, such as `audit.migrations`. The database finds it by its own rule
  for names: PostgreSQL takes the first `migrations` on the search path, so name the schema where each is migrated by
  itself.
- **A migration is a transaction with its row of the record**, so it ran or it did not. MySQL and MariaDB commit each
  change of the schema by itself: a migration that fails there leaves the steps before the failure and no row, so a
  small one is easier to mend. `outside_transaction()` is for a statement that runs in none, such as
  `create index concurrently`. Give such a migration one step.
- **One process at a time migrates a database.** Another one waits, a minute or for `lock_wait`, and then fails with
  `MigrationFault::LockTaken`. The lock belongs to the connection, so it goes with a process that dies, and a command
  that is dropped resets its connection. On a `Database` of `hold` that is the one of the caller, whose later calls are
  `DatabaseError::Ended` then. A pooler that gives each transaction another connection, such as PgBouncer in that mode,
  breaks the lock: migrate past it.
- On SQLite the lock is on a file beside the database, `<database>-migration-lock`, which only migrators open. It stays
  and holds nothing. The folder has to be writable, as SQLite needs it anyway.
- On SQLite a migration that drops a table or builds one anew runs with the foreign keys off, and the whole schema is
  checked at its end. A row that pointed nowhere before is a `BrokenForeignKey` there too.
- `MigrationError` has what went wrong, `fault()`, and what had run before it, `moved()`, which stays. What fails in a
  migration is a `MigrationFault::Failed` with its name and the `StepFault`.
- **A command that cannot be done to its end is refused before it changes anything**: one that takes back a migration
  without a way back is `OneWay`, one that takes back a migration that is not in the list is `Unregistered`, and one
  that runs is `NoBatchLeft` where too few numbers are left above the greatest batch of the record for what is pending.
- The statements have no deadline.
- `run` refuses a `Database` in a transaction by `DatabaseError::InTransaction`, the one of `in_test_transaction` too,
  since the lock and the transactions of the migrations stand outside of any.

## Seeders

```rust
fn list_seeders() -> Vec<Seeder> {
    vec![Seeder::new("countries", seed_countries), Seeder::new("users", seed_users)]
}

// What the command `seed` of `migrations::commands` does, for a program:
let seeders = Seeders::new(list_seeders())?;
seeders.run(&databases.database()).await?;
seeders.run_one(&databases.database(), "users").await?;
```

A `Seeder` is an async function of a `Database` under a name. `run` calls them in the order of the list and gives their
names, and `run_one` calls the one with the name. Nothing notes that one ran, so it runs again each time: let it write
what is missing alone, by `or_ignore`, or empty its tables first.

Each runs in a transaction, so one that fails leaves nothing, and those before it stay: `SeedError` names both. A seeder
with a `truncate` takes `outside_transaction()` on MySQL and MariaDB, where that statement ends the transaction. Each
call has the deadline of the `Database`, so give a long one `with_deadline(None)`, as the command `seed` does.

A `Database` in a transaction is refused by `DatabaseError::InTransaction`, since what is said to stay would go with
that one. The one of `in_test_transaction` is taken, so a test can fill its database by them.

## Factories

A factory makes rows of a model for a test and for a seeder. A function of the model gives it, with a value for each
field out of a `Fake`:

```rust
impl Post {
    pub fn factory() -> Factory<Post> {
        Factory::new(|fake| Post {
            id: fake.uuid(),
            user_id: 0,
            slug: format!("post-{}", fake.count()),
            title: fake.words(4),
            body: Some(fake.paragraph()),
            votes: fake.number(0..=20),
            created_at: fake.time(),
            updated_at: fake.time(),
            deleted_at: None,
        })
    }
}

let mut fake = Fake::from_seed(7);
let drafts = Post::factory().state(|post| post.votes = 0).make_many(&mut fake, 3);

async fn seed_posts(database: Database) -> Result<()> {
    let posts = Post::factory().attached(Post::tags(), 2, Tag::factory());
    let users = User::factory().children(User::posts(), 3, posts);
    users.create_many(&database.without_events(), &mut Fake::from_seed(7), 20).await?;
    Ok(())
}
```

| Call | Does |
| --- | --- |
| `state(\|post\| ..)` | changes each row |
| `sequence(\|post, place\| ..)` | changes each row by its place in the call, from 0 |
| `parent(Post::author(), ada)` | one parent for all rows, which is a row that is there or the factory of one |
| `children(User::posts(), 3, factory)` | writes rows that hold the key of each row |
| `attached(Post::tags(), 2, factory)` | writes rows, and links them to each row |
| `after_create(\|database, post\| async move { .. })` | runs behind each row, such as for links with values |
| `make(&mut fake)`, `make_many(&mut fake, 3)` | rows in memory, without what is related |
| `create(&database, &mut fake)`, `create_many(&database, &mut fake, 3)` | rows that are written with all that is related |

- **`create` goes through `Model::create`**, one insert for each row, so the listeners hear of it. All of a call runs in
  one transaction, and an error leaves none of it. For very many rows without anything related, `make_many` and
  `insert_all` ask less.
- **A key that the server makes is left out of the insert**, whatever the factory says. So `make` gives a row with the
  key of the factory, and `create` one with its own.
- A factory writes its `parent` once for a call, and none where the rows are the children of another factory by that
  column, or where the call writes no row. A later `parent` by a column takes the place of the earlier one, so a call
  can name another than the default of the model.
- **The same seed gives the same values**, in the order in which they are asked for, so a test that fails does so again.
  An `email` stands at `example.com`, which reaches nobody. `count` and `email` never repeat within one `Fake`, for
  what a unique index holds, and every other value can.
- **A `Fake` is no source for a secret**: whoever knows the seed knows every value.
- In a library a function that calls `parent`, `children`, `attached`, or `after_create` takes the mark `#[unconfined]`,
  since the factory it gives holds what will be written.

## Search

A `Search` finds the models of a text. A model says which of its columns are searched, and the application registers one
`Search` as a service:

```rust
impl Searchable for Post {
    fn index() -> &'static str {
        "posts"
    }

    fn searched() -> Vec<Expr> {
        (Post::title(), Post::body()).into_exprs()
    }
}

let services = Services::new().value(databases).value(Search::new(DatabaseSearch::new())).scoped(Database::for_request);

async fn search_posts(
    Service(database): Service<Database>,
    Service(search): Service<Search>,
    Query(asked): Query<Asked>,
) -> Result<Json<Vec<PostCard>>> {
    let query = Post::query().filter(Post::state().eq(State::Published)).with(Post::author());
    let posts = search.find(&database, query, &asked.text, 20).await?;
    Ok(Json(posts.into_iter().map(PostCard::of).collect()))
}
```

`find` gives the items of the query, the best first and 20 at most. **The query of the caller reads the rows, whatever
an engine says**, so its filters and its scopes hold, and an index that names the row of another tenant shows nothing of
it. Its orders and its limit do not count, since the engine says which row is better. An offset or groups are an error,
whatever the text is, and give it no `distinct`.

The text may come from a client as it is: no mark in it is an operator. Its words count up to the 16th, and as long as
they have 256 characters together. The rest is cut, though never within a word. A text without a letter or a digit finds
nothing, and neither does one whose first word is longer than that.

### Over the database

`DatabaseSearch` asks the database that holds the rows, in one statement. The table is the index, so nothing has to be
kept in step. `put`, `remove`, and `put_all` cost nothing over it: they tell the errors of the call and ask the database
nothing. So an application can keep the listener below when it changes the engine.

| Database | Finds a row with | Order | Index in the migration |
| --- | --- | --- | --- |
| PostgreSQL | every word | the better one first | `full_text(["title", "body"], SearchLanguage::simple())`, for its speed |
| MySQL, MariaDB | one word at least | the better one first | the same, without which the search is an error |
| SQLite | every word as a part of a column | by the key | none helps, since every row is looked at |

- The index has exactly the columns of `searched`, in their order.
- On PostgreSQL `DatabaseSearch::new().language(SearchLanguage::new("english")?)` takes the forms of a word as one. The
  index names the same language.
- **MySQL and MariaDB search committed rows alone.** Within a transaction the search finds neither a row that this one
  inserted nor the new words of one that it updated, not even behind a savepoint. It finds them behind the commit.

### Over an index beside the database

A `SearchEngine` of your own speaks to a service that searches, and the `SearchIndex` that it gives is told of the rows.
One type can be both:

| Trait | Method | Has to |
| --- | --- | --- |
| `SearchEngine` | `find(&lookup)` | give `Hits::Keys`, the keys of the rows for `text()`, the best first and `limit()` at most |
| `SearchEngine` | `index()` | give the `SearchIndex` that it keeps in an `Arc`, since it is told behind the commit, or `None` where it searches the tables themselves |
| `SearchIndex` | `put(&documents)` | take each document in place of the one with its `index()` and its `key()` |
| `SearchIndex` | `remove(index, &keys)` | take the documents out, where one that is not there is no error |

In a library each `index()` takes the mark `#[unconfined]`, as the other methods do.

A `Document` holds the columns of `searched` and the key, and no other column leaves the database. An `Encrypted` column
goes as it is stored. An error of an engine goes into the log as it is, so it may name neither a value nor the text.
Such an engine knows no filter and no scope, so of the rows it finds the query may leave some out, and `find` gives
fewer than its limit.

A listener on the event of the model keeps the index in step, with `events = PostEvent, after_commit` on the struct:

```rust
async fn index_posts(PostEvent(event): PostEvent, databases: Databases, search: Search) -> Result<()> {
    let database = databases.database();
    let post = match event {
        ModelEvent::Created(post) | ModelEvent::Restored(post) | ModelEvent::Deleted(post) => post,
        ModelEvent::Updated { before, after } => {
            if before.key() != after.key() {
                search.remove(&database, &before).await?;
            }
            after
        }
        _ => return Ok(()),
    };
    search.put(&database, &post).await
}

Application::new(router).services(services).listeners(Listeners::new().on(index_posts))
```

| Call | Does |
| --- | --- |
| `put(&database, &post)` | reads the row again, and puts what is stored, or takes a row out that is gone or that a scope leaves out |
| `remove(&database, &post)` | takes the row out, though it may still be stored |
| `put_all(&database, Post::query())` | puts every row of the query, 500 at a time |

- **Each waits for the outermost commit**, and a rollback drops it. `put` reads the row behind the commit, so one call
  is right for every event, and a late one writes no old state. A change of the key alone needs `remove` with the row
  before it too, else the document of the old key stays in the index. Two writes of one row at the same moment can still
  reach the engine in the other order, since no lock spans the database and the index. The next `put` of the row mends
  that.
- **A scope needs its value here too.** The `Database` of a listener carries none, so a model with a tenant takes
  `databases.database().with(Tenant { id: post.tenant_id })`. Without it the call is an error, before the commit.
- **Where the engine fails, the write stands** and the log has the error. `find` gives it to its caller.
- **`put_all` fills an index**, and is for behind an `insert_all` or a write by a query, which no listener hears of.
  Outside of a transaction the error of an engine ends it and goes to the caller, so that a command notices. Run it
  again then. Within one it goes into the log. It takes no row out, so behind a deletion of many rows `remove` each.

In a test `MemorySearch` is an index in memory. `documents("posts")` gives what it holds, and `refuse("no answer")` has
every call fail from then on.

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
- On MySQL and MariaDB `DatabaseSearch` finds none of the rows that the test wrote, since their full text search knows
  committed rows alone. Take `MemorySearch` for such a test.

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
  a test meets the state that a server is in. `TransactionWatch` follows a connection by it: `begin` before the texts
  run and `succeed` once all of them did. Its `state` is `Unsure` where only the server knows, and `settle` takes what
  that one said. Where it said that none is open, the server ended the transaction by itself, and `is_gone` tells so
  until the next one is open. So a driver that has to ask its server answers `is_transaction_gone` by it.
- **A text tells nothing of what a server ends by itself**, such as MySQL at a change of the schema, so the driver tells
  the watch by `doubt`. `of` reads one statement, and promises nothing for several in one text. A watch is not for
  SQLite, where a savepoint can begin a transaction and its release can commit it.
- **What a statement changed is 0 where it only reads.** A server such as PostgreSQL counts the rows of a query too, and
  the driver leaves that out. `split_verb` gives the first word that tells it, past brackets and the comments of the
  dialect. It gives an empty one where no verb stands there, such as at a comment that MySQL runs, or at `select1`.
- **A driver prepares and keeps statements beneath `run`**, within a bound of its own, so nothing above it asks for
  that. A driver for MySQL sends one that makes or drops a function, a procedure, or an event as a query, since the
  server prepares none of these and `MigrationCommand::Fresh` drops them.
- **A driver has no deadline and no pool.** This package holds the deadline of a call, drops its future, and has
  `canceller` cancel what still runs. `reset` has to be right after that, and after a cut at any place.
- **A stream that is dropped leaves the rest of its answer** to the call behind it: `reset` on the way to a pool, and
  `check` in a held session, whose transaction goes on.
- **A `DriverError` has no way in for the words of a server**, which repeat values: its `detail` is a `&'static str`.
  The server gives its code, the name of a constraint, and the position in the text. By the name of the constraint an
  application answers an insert that lost as the rule `unique` does, so give it wherever the server has it. What every
  driver has to say stands there in one wording: `unreadable`, `unfit`, and `for_another_database` make such errors, and
  `NoConnection` has the details for `unreachable`.
- **The lock of a migrator belongs to the session**, so `reset` has to give back such locks too.
- The session is in UTC, and each value of a row is the case of `Value` that `rattlevel_query` names for the type of its
  column.
- `Database::raw` gives the connection beneath, and `RawConnection::as_any_mut` the type of the driver. A driver gives
  it out by a function of its own, such as for `copy` of PostgreSQL. `finish().await` gives it back.

The traits were weighed against three servers. MySQL ends a transaction by itself, which `is_transaction_gone` tells:
an error of its protocol does not say so, and its driver has to ask. It sends the whole answer of a stream without a
stop, and gives the key of an insert in its answer. MariaDB ends a transaction too at repeatable read, from 11.6.2 on,
where a statement locks or changes a row that is newer than what the transaction sees: the error 1020. Its driver gives
that one the kind `SerializationFailure`, at which `retry_transaction` begins anew. SQLite has no network and blocks its
thread: each future may wait for a thread of its own, and `begin immediate` takes its one lock to write at the begin,
where a second writer waits. It ends a transaction by itself too, at some errors such as a full disk, and says so when
it is asked for its state. Its driver gives an error of the code `SQLITE_BUSY` the kind `LockUnavailable`, for `attach`
and for a pragma too, since the lock of a migrator waits by it, and its `reset` leaves nothing attached.

## For the driver of a server over the network

The module `server` reads which servers an application speaks to, so that each driver takes the same variables and
refuses them by the same rules. `Servers` is a section of `config!`, whose doc lists them, and a driver gives its login
alone, over the settings of its client:

```rust
use rattlebell__rattlevel_app::{config, FromEnv, Secret};
use rattlebell__rattlevel_database::server::{
    has_parameter, LoginParts, ServerAddress, ServerLogin, Servers, TlsChoice,
};

/// The settings of the client, which hold the password where the URL has one.
#[derive(Clone)]
struct Login(Settings);

config! {
    /// What a login by its parts says beside them, here nothing.
    struct NothingBeside {}
}

impl ServerLogin for Login {
    type Beside = NothingBeside;

    fn from_url(url: &str) -> Result<Login, String> {
        Settings::from_url(url).map(Login).map_err(|error| error.to_string())
    }

    fn from_parts(parts: LoginParts, _beside: NothingBeside) -> Login {
        Login(Settings::new(parts.host(), parts.port().unwrap_or(5432), parts.user(), parts.name()))
    }

    fn said(&self, url: &str) -> Vec<(&'static str, bool)> {
        vec![("PASSWORD", self.0.password.is_some()), ("TLS_ROOTS", has_parameter(url, "roots"))]
    }

    fn set_password(&mut self, password: &Secret<String>) {
        self.0.password = Some(password.expose().clone());
    }

    fn set_tls(&mut self, choice: TlsChoice) {
        self.0.needs_tls = choice == TlsChoice::Require;
    }

    fn set_roots(&mut self, path: String) {
        self.0.roots = Some(path);
    }

    fn set_prepared_statements(&mut self, count: usize) {
        self.0.prepared_statements = count;
    }

    fn set_address(&mut self, address: &ServerAddress) {
        self.0.host = address.host().to_string();
        self.0.port = address.port().unwrap_or(self.0.port);
    }
}

let servers = Servers::<Login>::from_env(&env.prefixed("DATABASE"))?;
let settings = servers.connection(|Login(server)| MyDriver::new(server));
```

- **`connection` opens each server by its own login**: the one that is written to, then those that are only read, which
  differ by `set_address` alone.
- **`said` tells of each variable that a URL can say too**, those of the driver among them, whether this one does. One
  that is set beside a URL that says it is a fault, as `HOST`, `PORT`, `USER`, and `NAME` are beside every URL.
  `find_faults` tells what else is wrong with the URL.
- **The text of a refused URL goes into the fault as it is**, so it repeats nothing of the URL, which holds a password.
- `has_parameter` finds a parameter in the URL for a client that does not tell its default from a word that was said.
- `is_own_machine` tells whether a server needs no TLS where nobody said a word of it. A driver asks it where it opens a
  server, by the host of that one.

A driver keeps its `Servers` behind a type of its own, with `login_mut` for what it reads beside these variables.
`Servers` has no `Debug` and no comparison, since the login holds the password.

## For the packages built on it

- **A connection comes back as new or not at all.** After each use it is reset, in a task of its own and not in the time
  of the request: nobody can tell from a statement whether it left something in the session, such as a setting that
  holds a tenant. A call that was cut and a stream that did not come to its end get 100 ms to end, then a cancel. What
  takes more than 5 seconds is closed.
- **A held session goes on behind a stream that did not come to its end**, whether its reader left between two portions,
  its reader left while the server worked on one, or a portion failed. Its next call waits until the rest of the answer
  has ended, by the same cancel and within the same 5 seconds. Beyond them the session has ended, and so it has behind a
  portion that outlasted its deadline. On PostgreSQL a cancel and a portion that failed at the server fail the
  transaction, as each statement that fails does, so all that is left to it is its rollback.
- An idle connection is checked before it is lent once it lay idle for more than a second.
- **A stream and a `raw` connection have a held connection for themselves.** Every other call on it is
  `ConnectionBusy` at once, in place of a wait for each other without end.
- A name of a connection is a type, as the name of a route is. What takes a list of names from an application gives the
  `NameFault` of `rattlevel_http`.
- `after_commit` is the place for a job or an event of a queue: it knows of each transaction, the one of a test too.
- **`Database::with` carries a value of the request to where only the `Database` goes.** `Carried` holds one value of
  each type, so give yours a type of its own and no bare `i64`. Every clone, `on`, and each transaction have it too. A
  `Scope` reads it by `carried.get::<T>()?`, whose error names the type and is a 500, and any other code by
  `database.carried()`.
- **`Cipher` is what `rattlevel_auth` or an application implements** for `Encrypted`. The `purpose` it gets is the name
  of the column with its table. A text has to open for its own purpose alone, and no error may name the text, since it
  goes into the log.
- **A package with a model of its own** derives it as an application does, and depends on this package and on
  [`rattlevel_query`][rattlevel_query]. It brings the migration of its table as a function that the application puts
  into its list. Its functions take the `&Database` as an argument, so that their writes stand in the transaction of the
  caller. Where a model of it has a scope that asks for a value, its README names the value that an application gives
  `with`.

`Database`, `Databases`, the settings, `Transaction`, `RowStream`, `Chunks`, `ModelChunks`, `RawConnection`, and
`FakeDriver` hold connections, tasks, or closures, so they are no values and have no comparison and no `Debug`.
`Answer`, `Asked`, and `FakeCall` hold floats, so their comparison is only loose. A `Debug` of these three shows no
value of a statement or a row. `Migrator`, `Migration`, `Steps`, `Seeder`, and `Seeders` hold connections or functions,
so they are no values either, and neither is a `RowRule` of the module `rules`, which holds closures. The `Debug` of
`ListRequest`, `Listing`, and `PageLink` shows no item and nothing that a client sent. `MigrationError`,
`MigrationFault`, `StepFault`, and `SeedError` can hold an `Error` of `rattlevel_http`, which has no comparison, so they
have none, and their `Debug` shows the text of their `Display`. A `DatabaseError` is a value without a `Display`, for
the reason that "What goes wrong" gives.

Of the models, `Encrypted` has no comparison, since two texts of one value differ, and its `Debug` shows nothing of it.
`Carried` holds values of any type, so it has neither a comparison nor a `Debug`. A `ModelQuery` is a statement under
construction, an `Edit` is a row under change, and a `Found` or a `FoundIn` is an argument of a handler, so they are no
values and have neither. The same holds for what a relationship is made of: `Relation` and `BelongsToKind`, the marks
`Many`, `One`, `Indirect`, `Owner`, `Required`, and `Linked`, `Through`, `NumberOf`, `Condition`, `KnownOrNot`, and the
`Ahead` of a query that loads. An enum of `kinds!` has what the application derives for it. `NotDeleted` only names a
scope, and `NoKind` and `NextKind` are the list of models that `kinds!` writes, so none of them has a value. Neither
have the four types that a model written by hand names: a `ScopeEntry` holds a function, `Stamps` hold expressions,
which have no comparison, a `KeyOrigin` can hold a `Value`, whose comparison is only loose, and the key of a row, and a
`Moment` holds the random bytes of a key. A `Factory` holds closures, and a `ParentRow` can hold a `Factory`, so they
have neither too. A `ModelEvent` holds assignments, so it has a `Debug` and no comparison. The event that the derive
declares has no `Debug`, since it would show the row.

Of the search, `Search` holds an engine and `MemorySearch` what it was told, so they are no values and have neither a
comparison nor a `Debug`. A `Document` holds values of rows, so its comparison is only loose, and its `Debug` names the
kind of each value alone. `Lookup` and `Hits` hold expressions, so they have no comparison. The `Debug` of a `Lookup`
leaves its text out, which came from a client.

## What is proven

`bell check`, the verified build of bell, proves what the text of a statement tells, what a session decides, what a
command of the migrations does, what a query of a model asks for, and what a client can ask of a list and of a search,
and no proof takes an axiom.

### What the text of a statement tells

The package of a driver can build on the first three, whose functions are public. What follows from their contracts
stands in `lemmas/Laws.antt`.

- **`TransactionEffect::of` answers by one table of words**, written after the grammars of the four servers. A text that
  begins with `commit`, `end`, `rollback`, or `abort` has an effect, unless it ends a transaction that was prepared.
- **`split_verb` passes over blanks, brackets, and what the server of the dialect takes for a comment, and over no
  more.** The verb is of lower-case letters of ASCII or empty, and the text ends with what stands behind it.
- **Each method of `TransactionWatch` leaves the state that its documentation names.** A transaction is gone by the word
  of the server alone and stays so until another one is open, and behind an unclear statement the state is `Unsure`.
- **The last statement of each step that this package writes reads back as what the step does**, at every depth, with
  all options, and in every dialect. Two depths have two names of savepoints, and none of them needs a quote.

All of these are `#[total]`, so they always end and never panic, but for `begin` and `succeed` of the watch, which run
an iterator of the caller.

**Whether the servers do as their documentation says is not proven.** The tests run the steps on each of them.

### What a session decides

A session is one connection for several calls: that of a transaction, one of `hold`, or that of a test.

- **Which call passes**: one in the innermost open transaction, and one outside of any where none is open, or in a test
  whatever is open. Where the session or the transaction of the call has ended it is `Ended`, where another one is open
  within it `InnerTransactionOpen`, and beside a stream or a raw connection that is not over `ConnectionBusy`, in this
  order.
- **What a dropped transaction leaves**: those further out as they were, and one rollback that is owed, that of the
  transaction right above them. A commit or a begin above them that was under way does not count as done.
- **What holds while a commit is under way**: the transaction is over before the server is asked, and its rollback is
  owed until the server has answered. So a commit that fails leaves nothing else to do, and one of the server that goes
  through stands, even where the session ended meanwhile.
- **Of which kind a step is**: a begin, a commit, and a rollback go to the transaction of the server at depth 1 outside
  of a test, and to the savepoint of their depth everywhere else. Outside of a test the commit of an outermost
  transaction is that of the server, and no other is.
- **Where the work of `after_commit` goes**: the commit of an outermost transaction hands it out, and any other gives it
  to the transaction around it, behind the work that waits there. None is lost, none is handed out twice, and the order
  stays.
- **That no transaction comes back**: one that was dropped, that was sent to be committed, or that ended with the
  session is not open again and starts no commit, whatever calls follow.
- **Which failure stays kept** of a transaction: the first one, where those behind it are refused for it alone. So a
  deadlock is still worth another attempt.

The private functions that decide all of this always end and never panic.

**Nothing is stated of the way to the server**: that each step is sent where the session says so, that calls take turns,
and that a server does what the statement says. The tests hold the first two, and run the statements on each server.

### What a command of the migrations does

Every command is planned before it changes anything, from the list of the application and the rows of the record. The
plan is exact: for each command one equation gives its moves in their order, or the fault.

- **What runs** is what the record does not name, in the order of the list. `Run` puts it into one batch above every
  batch of the record, and `RunStepwise` gives each the batch above the one before it. None runs twice where no name
  stands twice in the list, and once the record has the moves, a second run plans none.
- **What is taken back** is what the command names and no other, from the one that ran last: by the batch, and within a
  batch against the order of the list. Those that are not in the list are the last of their batch, by their names.
- **A command is planned whole or refused.** The fault of one that takes back names the first migration on its way that
  the list does not have or that has no way back. One that runs fails where the batches of an `i64` do not suffice, and
  for no other cause, and `Fresh` never fails.
- **`Refresh` is `Reset`**, and then a `Run` on an empty record.
- **`status()`** has each migration of the list in its order, pending behind another one exactly where one further down
  the list ran, and behind them those that the record alone has.
- **Which table a preview of `Fresh` takes for the record**: the only one of exactly its name, or else the only one
  whose name differs in the case of letters alone. Where several fit it takes none.
- **Who has the lock**: another process has it where the server says `FailureKind::LockUnavailable`. Every other failure
  stays one. The `kind` of a `DatabaseError` is that of the error of its driver, or `None` where the driver gave none.
- **What a preview leaves open**: a table that may have changed stays one in all that follows, and behind a statement or
  a function every table may have.

The private functions that plan always end and never panic. Of the public ones `DatabaseError::kind`,
`DriverError::kind`, and `ConnectionFault::cause` are `#[total]`, and the last two give what the value holds.

**What becomes of the plan is not proven**: that the migrator carries it out, that the server keeps it, and that no two
migrators run at once. Neither is that no name stands twice in the list, which `Migrator::new` refuses, or in the
record, whose key it is. Of a preview nothing is stated of which table a change touches, of which statements follow from
the table as it is, and of what `rattlevel_query` tells of an object of the database. The tests hold all of these.

### What a query of a model asks for

- **No scope is lost on the way.** A query asks each scope that it is given and did not leave out, and behind them each
  condition that waits for the `Database`, such as `exists` of a relationship. Where all are known, it has the condition
  of each, in this order, and no other. The first one that fails is the error of the call, so there is no query then.
- **`without` leaves out one scope more**, and so do `with_deleted` and `only_deleted`, which call it. After every other
  call that builds a query the same ones are left out, and no condition that waits is lost. `when` runs a function of
  the caller, so nothing is stated of it.
- **A joined condition asks each of its parts**, by `|` as by `&`, from the left. It is known only where every part is,
  and the first that fails is its error, so a scope whose value is missing is an error, whatever stands beside it. To
  join two conditions loses no part of either and keeps their order.

**What stands around this is not proven.** The first two are steps of this package that state no contract. Of the others
the packages and the library below state nothing:

- that a query hands the scopes that it leaves out and the conditions that wait in it to what asks them, and each answer
  to `filter`,
- that a query is given the scopes of its model and the one of the soft deletion,
- that two scopes have two `TypeId`s,
- that `filter` of `rattlevel_query` adds each condition to the statement, and that its `all` and `any` keep the parts of
  a joined one,
- that `carried.get()` finds what `with` was given.

The tests hold these too. What an application writes in a `Scope` is up to it. The rules `unique` and `exists` ask a
table and no model, so no scope holds there.

### What a client can ask of a list

- **Which sizes `PerPage::up_to` takes**: a `default` from 1 to `max`, and no other. Else its error holds the two
  numbers as they were given. Each `PerPage` with a `max` has such a `default`, wherever it comes from.
- **How large a page is**: the `default` of the program, or a number from 1 to `max` that the client says. So where a
  `max` stands, the size is always from 1 to it, also for a client that says nothing. A 0, a number above `max`, all
  that is no number, and a parameter that stands twice are refused. An empty one counts as one that was not sent.
- **Without a `max`** the client has no say, and the size is the number of the program as it is. Of that nothing is
  promised, and with a 0 each page is a 500.
- **Which page is read**: that of the number that the client says, which is never 0, or else the first one. A page that
  lies too far for the database is refused, as is a `page` that is not a number from 1.
- **Which numbers the links show**, for every page and every last page of 64 bits: nine entries at most, which rise
  from 1 to the last page, with the two on each side of the current one. A gap stands exactly where two pages or more
  are left out.
- **What a link holds**: the path, a `?`, and a form with the parameters that it repeats, in their order, and the page
  or the cursor behind them. It repeats those that `keep` names, and `per_page` where a `max` stands, but never `page`
  or `cursor`, also where `keep` names these. Behind a path with neither a `?` nor a `#`, the query of a link reads back
  as exactly these pairs, so no value of a client adds a parameter or ends the query.
- **Where the links beside a page with a number lead**: the one back to the page before, or to the last page from behind
  it, and never to the page 0. The one forward stands exactly where another page follows.
- **`page_links()`** has the link to each page that is shown, in their order, and an entry without one for each gap.
- **`from` and `to`** are the places of the first and the last item on the `current_page` of the `per_page` that stand
  beside them, as far as 64 bits count. A page without an item has none.

`PerPage::up_to` and the private functions that read the parameters, and that choose the size, the numbers, and the
parameters of a link, are `#[total]`: they always end and never panic, whatever the client sends. Those that write a
link, cut a query into a page, or ask a page for its number are not, since they call functions of `url` and
`rattlevel_query` that are not marked so.

**What stands around this is not proven**:

- that each refusal is a 400, whose text names the parameter and not its value: an `Error` of `rattlevel_http` states
  nothing of what it holds,
- that `read_pairs` of `rattlevel_http` gives the pairs that stand in the query,
- that the path of a request holds neither a `?` nor a `#`, since its parser cuts it at the `?` and refuses the `#`,
- that `paginate` and `simple_paginate` send the query of the page that is proven here, and that `cursor_paginate` cuts
  its query by the size that is chosen,
- that `page()` and `per_page()` of a `Page` of `rattlevel_query` tell what the page was asked for, and so that the
  number from which the links and the places are told is that of the page,
- which page a token leads to, and that the links beside a page that is read by a token stand exactly where it has a
  token for them,
- that the JSON of a page holds these numbers and links.

The tests hold these too.

### Which words a search looks for

- **A `Lookup` has one word at least and 16 at most**, and they have 256 characters together at most. Each has a letter
  or a digit of ASCII, or a character beyond ASCII, so none is empty. None holds a blank or a control character, so none
  holds a zero byte either.
- **They are the words of the text in their order**, up to the first one with which they are too many or too long. A
  word ends at each blank and each control character, and what has neither a letter nor a digit is none.
- **`Lookup::text()` has one blank between each two**, and split there it gives the same words again.

A `SearchEngine` can build on these: `text()` has them in its contract, and the last one stands in `lemmas/Laws.antt`.

**Which characters beyond ASCII are a letter or a digit is not proven**, since the standard library states it for those
of ASCII alone. So where such a character stands among marks alone, the contract leaves open whether that is a word.

## Not here

- No driver: each is a package of its own.
- No relationship that loads at its first use, and none over several columns.
- No many to many with a parent of several kinds, and nothing that loads behind such a parent: call `load` for the rows
  of each kind.
- No order by a number over a relationship, and no condition on one but `exists`.
- No key of a model over several columns.
- No engine of a search that is a service of its own, and no queue before an index.
- No command for a preview of the migrations, and none for another connection than the default one: a `Migrator` does
  both in a command of the application.
- No HTML for the links of a list: `page_links` gives what a template shows.
- No prepared statement that a program holds by hand: the driver keeps them.

## License

Apache License 2.0, see [LICENSE](LICENSE).

[rattlevel_auth]: https://rattlebell.com/packages/rattlebell__rattlevel_auth
[rattlevel_mysql]: https://rattlebell.com/packages/rattlebell__rattlevel_mysql
[rattlevel_postgres]: https://rattlebell.com/packages/rattlebell__rattlevel_postgres
[rattlevel_query]: https://rattlebell.com/packages/rattlebell__rattlevel_query
[rattlevel_sqlite]: https://rattlebell.com/packages/rattlebell__rattlevel_sqlite
[pool_async]: https://rattlebell.com/packages/rattlebell__pool_async
