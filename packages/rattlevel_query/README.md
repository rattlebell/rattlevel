# @rattlebell/rattlevel_query

The query builder of rattlevel, for PostgreSQL, MySQL, MariaDB, and SQLite. It turns a query into the text of a
statement and, beside it, the values the statement binds. It runs nothing: it does no IO, knows no driver, and
awaits nothing. A value never becomes part of the text, a name is always quoted, and what a database cannot do is an
`Err`, never a statement that does something else.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet.

## Example

```rust
use rattlebell__rattlevel_query::{col, set, sql, table, Dialect, FromRow, Parameters, PostgresParameter};

table! { pub struct Users("users") { id: i64, email: String, nickname: Option<String>, votes: i32 } }

#[derive(FromRow)]
struct User {
    id: i64,
    nickname: Option<String>,
}

// Over names.
let statement = table("users")
    .select(["id", "email"])
    .filter(col("votes").gt(100) & (col("nickname").is_null() | !col("email").ends_with("@example.com")))
    .order_by(col("votes").desc())
    .limit(10)
    .build(Dialect::Postgres)
    .unwrap();
assert_eq!(
    statement.text(),
    "select \"id\", \"email\" from \"users\" where \"votes\" > $1 \
     and (\"nickname\" is null or not (\"email\" ilike $2 escape '!')) order by \"votes\" desc limit $3"
);
let Parameters::Postgres(values) = statement.parameters() else { panic!() };
assert_eq!(values[0], PostgresParameter::Int4(100));

// Over typed columns: `Users::votes().gt("many")` does not compile.
let statement = table(Users).filter(Users::votes().gt(100)).build(Dialect::MySql).unwrap();
assert_eq!(
    statement.text(),
    "select `users`.`id`, `users`.`email`, `users`.`nickname`, `users`.`votes` from `users` \
     where `users`.`votes` > ?"
);

// Rows, an upsert, and raw SQL with bound values.
let row = set! { email: "ada@example.com", votes: 1 };
let upsert = table("users").insert([row]).on_conflict("email").update("votes");
assert_eq!(
    upsert.build(Dialect::Sqlite).unwrap().text(),
    "insert into `users` (`email`, `votes`) values (?, ?) \
     on conflict (`email`) do update set `votes` = excluded.`votes`"
);
let seasons = vec![1, 2];
let raw = sql!("votes * " {3} " > 10 and season in (" {..seasons} ")");
assert_eq!(raw.build(Dialect::Postgres).unwrap().text(), "votes * $1 > 10 and season in ($2, $3)");
```

## API

- `table(source)` starts a `Query` of a table by its name, of a `Table`, or of a `Source`, and `select(columns)` one
  of expressions alone. `Query` has
  - `select`, `distinct`, `distinct_on`, `filter`, `join`, `left_join`, `right_join`, `full_join`, `cross_join`,
    `group_by`, `having`, `order_by`, `limit`, `offset`, `lock(RowLock)`, `with`, `with_recursive`, `union`,
    `union_all`, `intersect`, `except`, `when(is_wanted, change)`, and
    `build(dialect) -> Result<Statement, BuildError>`;
  - `count()`, `aggregate(..)`, and `exists()`, the queries of these answers;
  - `named(alias)`, the query as a `Source` of another, which `lateral()` lets see the tables before it;
  - `insert(rows)`, `insert_from(columns, query)`, `update(assignments)`, `increment`, `decrement`, `delete()`, and
    `truncate()`, which start the statements of the same names, each with a `build`;
  - `paginate`, `simple_paginate`, and `cursor_paginate`; see "Pagination".
- `Expr<T>`: a column, a value, or what operators and functions make of them, of the type `T`, or of `Dynamic` where
  the program does not know it.
  - `col(name)`, `value(value)`, `star()`, `star_of(table)`, `Expr::column(name)`, `in_table(alias)`,
    `as_type::<U>()`, `alias(name)`.
  - `eq`, `ne`, `lt`, `le`, `gt`, `ge`, `is_distinct_from`, `is_null`, `is_not_null`, `between`, `is_in`,
    `is_not_in`, `is_in_query`, `is_not_in_query`, `exists(query)`. Conditions join with `&`, `|`, and `!`, or as
    lists with `all` and `any`.
  - `like(Pattern)`, `contains`, `starts_with`, `ends_with`, `lower`, `upper`, `trim`, `length`, `concat`,
    `coalesce`, `abs`, and `+`, `-`, `*`, `/`, `%`.
  - `date`, `year`, `month`, `day`, `weekday` of a date, `time`, `hour`, `minute`, `second` of a time, and all of
    them of an instant.
  - `json()`, then `at(key or index)` as often as needed, and `as_text`, `as_integer`, `as_number`, `as_bool`,
    `length`, `is_present`, or `contains(item)`.
  - `count`, `count_distinct`, `min`, `max`, `sum`, `average`, `count_rows()`, each with `filter_rows(condition)`.
  - `row_number()`, `rank()`, `dense_rank()`, `percent_rank()`, `cumulative_distribution()`, `ntile(buckets)`, `lag`,
    `lead`, `first_value`, `last_value`, `nth_value`; they and each aggregate take `over(Window)`.
  - `asc`, `desc`, then `nulls_first` or `nulls_last`; `case_when(condition, result)`; `search(columns, text)`.
- `set! { name: value }` is a row of an insert or the change of an update, as `Assignments`; `Expr::set(value)` is
  one `Assignment` of a typed column.
- `Insert`: `or_ignore()`, `on_conflict(key)` and then `update(columns)`, `set(assignments)`, or `ignore()`,
  `returning`, `build`, `build_split`. `Update` and `Delete`: `returning`, `build`. `Truncate`: `restart_identity`,
  and a `build` that gives a list.
- `sql!` and `Raw`: see "Raw SQL".
- `table!` and the trait `Table`, the derives `FromRow` and `DatabaseEnum`, the traits `ToValue`, `FromValue`, and
  `IntoAssignments`: see "For a package of models".
- `Statement`, `Parameters`, `Row`, `Columns`, `Value`: see "For a package that runs statements".
- `Date`, `Time`, `Decimal`, `Uuid`, and `Json<T>`, the values neither std nor `@rattlebell/datetime` and
  `@rattlebell/timezone` have.
- `BuildError`, `PageError`, `RowError`, `ValueError`, `DecimalError`, and `UuidError`, each a `std::error::Error`.
  They name tables, columns, features, and types, never a value, so their texts may stand in a log.

The calls take what they get, and `build` answers the first thing that is wrong. `Dialect::supports(Feature)` tells
before what a database lacks.

## The two layers

`col("votes")` is an `Expr<Dynamic>` and takes any value beside it; the database says whether it fits.
`Users::votes()` is an `Expr<i32>` and takes an `i32`, an `Option<i32>`, an `Expr<i32>`, an expression of `Dynamic`,
raw SQL, or a query with one value. Anything else is an error of the compiler. The two mix, and `as_type::<U>()`
changes the type of an expression with nobody to check it.

- A typed column is a function, `Users::votes()`, and no constant, since the verified build takes no constant of a
  type of another crate.
- A text that names a table or a column is split at its dots, `users.email`. An array gives the parts as they are,
  for a name that holds a dot: `col(["users", "e.mail"])`. No text is a wildcard, an alias, or a function: those are
  `star()`, `alias`, and the functions above.
- `eq(None)` is `is null` and `ne(None)` is `is not null`. `is_in` of an empty list is `1 = 0`, and a `None` in the
  list finds NULL.
- `/` and `%` leave the fraction out between columns of integers and keep it between those of `f64` or `Decimal`, on
  each database. Between columns of `Dynamic` they do what the database does with the types it finds there.
- In `like` a `%` or `_` of a text is that character; wildcards are `Pattern::any()` and `one()`.
- `Users` as a table is read with its columns by name in place of `*`.

## Values

| Rust | Bound on PostgreSQL | On MySQL and MariaDB | On SQLite |
| --- | --- | --- | --- |
| `bool` | `bool` | 0 or 1 | 0 or 1 |
| `i8`, `i16`, `u8` / `i32`, `u16` / `i64`, `u32` | `int2` / `int4` / `int8` | integer | integer |
| `u64` | `int8`, beyond an `i64` `numeric` | unsigned integer | integer, beyond an `i64` an `Err` |
| `f32`, `f64` | `float4`, `float8` | `double`; NaN and the infinities an `Err` | real; NaN an `Err` |
| `Decimal` | `numeric` | `decimal`, over 65 digits an `Err` | integer or real; what neither holds exactly an `Err` |
| `String`, `&str` | text; a zero byte is an `Err` | text | text |
| `Vec<u8>`, `&[u8]` | `bytea` | bytes | blob |
| `Uuid` | `uuid` | text of 36 characters | text of 36 characters |
| `Json<T>`, `rattlebell__json::Value` | `json` or `jsonb` | text | text |
| an enum with `#[derive(DatabaseEnum)]` | text, or an enum of the server | text | text |
| `Date`, `Time` | `date`, `time` | `date`, `time` | text, `2026-12-21`, `04:05:06` or `04:05:06.07` |
| `LocalDateTime` | `timestamp` | `datetime` | text, `2026-12-21 04:05:06` or with a fraction |
| `DateTime` | `timestamptz` | `datetime` in UTC | text, the same in UTC |

`Option<T>` is NULL or the value. What is below a microsecond is cut on each database, since none holds it: that is
the one change of a value that is no error. SQLite holds a decimal exactly if it is a whole number of an `i64` or has
15 digits at most. It compares dates and times as texts, so a column needs one form in all its rows: the one of the
table above, which `current_timestamp` writes too. A fraction in it has no zero at its end, and an instant no `T`
and no `Z`.

`FromValue` reads each type back from every form its databases give: a boolean from 0 or 1, an integer from a whole
decimal, which is what a sum is, a UUID from its text or its 16 bytes, a date from a text. A value out of range is an
`Err`.

## Databases

PostgreSQL from version 15, MySQL from 8.4, MariaDB from 10.11, SQLite from 3.45. `scripts/check-databases.sh` of the
repository runs every statement of the tests on the oldest and the newest of the three servers and on SQLite.

| Lacking, so an `Err` | Where |
| --- | --- |
| `distinct_on` | all but PostgreSQL |
| `full_join` | MySQL, MariaDB |
| `lateral` | MariaDB, SQLite |
| a lock on rows | SQLite |
| `with` before an update or a delete | MariaDB |
| `returning` of an insert | MySQL; MariaDB beside `or_ignore` and `ignore`, where it answers the rows left out too |
| `returning` of an update | MySQL, MariaDB |
| `returning` of a delete | MySQL; MariaDB beside a join or an alias |
| `returning` beside an alias of the changed table | SQLite, which knows the changed table alone there |
| the key of an upsert, unless `or_any_unique()` says that any key may count | MySQL, MariaDB |
| an outer join in an update or a delete, its order, and its limit | PostgreSQL, SQLite |
| a join in a delete | SQLite |
| full text search, and `contains` of a JSON array or object | SQLite |
| `%` between columns of `f64` or `Decimal`, and a zero byte in a pattern | SQLite, which would cut both |

What the databases do differently and this package does not hide:

- NULL is the greatest value of an order on PostgreSQL and the least one elsewhere, unless the order says where it
  stands.
- `like` and the comparisons of texts follow the collation of the column. On SQLite upper and lower case are alike
  for the letters of ASCII alone.
- On MySQL and MariaDB an assignment of an update sees the ones before it, and `truncate` ends the open transaction.
- `or_ignore` leaves out the rows with a key the table has and no others: MySQL and MariaDB get an update that
  changes nothing, since their `insert ignore` lets wrong values pass too.
- A search finds rows with all words on PostgreSQL and with one on MySQL and MariaDB, which need a full text index
  over exactly the columns of the search.
- PostgreSQL takes an expression with a bound value in the select list and in `group by` for two. Group by its alias.
- MySQL and MariaDB take no two columns of one name in a query that another one reads as a table. `count()` and an
  insert from a query rename such columns, but not the ones behind a `star()`, such as one over a join of two tables
  with an `id`, nor those of a side of a union, whose names the rows show. Name the columns, with an `alias`.
- A name longer than the database keeps is an `Err`: 63 bytes on PostgreSQL, 64 characters on MySQL and MariaDB.

### JSON

A question about a document answers NULL where it has no value there or one of another type. An integer beyond an
`i64` is NULL. On PostgreSQL the column is a `jsonb`. The path stands in the text of the statement, quoted as a name
is, since a database finds an index over an expression only by the path itself. A key that has no form in such a path
is an `Err`: one with a zero byte, on SQLite one with a `"`, on MariaDB one that begins with `-`. MariaDB compares
keys and texts of a document as they are written, so neither a path nor `contains` nor `eq` finds one with a `\u`
escape; `Json<T>` writes one only for a control character.

- `contains(item)` finds a number, a text, a boolean, or `null` among the items of the array itself. An array or an
  object is contained as the database says: MySQL and MariaDB look into nested arrays too, PostgreSQL does not.
- `eq` between two whole documents is one of their values on PostgreSQL, MySQL, and MariaDB. SQLite compares their
  texts, without the blanks, so the order of the keys and the form of a number count: `1.0` is not `1`.

## Raw SQL

`sql!` takes string literals, and between them `{value}`, which becomes a parameter, or the expression it is, and
`{..list}`, one for each item. An empty list is `BuildError::EmptyList`. The `Raw` it makes stands wherever an
expression, a source, or a key of an order can, or builds as a statement of its own. A text put together while the
program runs becomes SQL through `Raw::from_trusted` alone, whose name says who answers for it; a text from a request
never does by accident.

A mark in the text that the database would read as a parameter is `BuildError::ParameterMark`, since it would shift
each value behind it: `$1` on PostgreSQL, `?` on the other three, and `:name`, `@name`, `#name`, and `$name` on
SQLite. The check does not read the SQL, so it also counts a mark in a quoted literal, such as the one in `'12:30'`
on SQLite. Bind such a literal: `{"12:30"}`.

## Limits

A statement takes 65,535 parameters, on SQLite 32,766. More are `BuildError::TooManyParameters`.
`Insert::build_split` gives as many statements as the rows need, in their order; only a transaction around them makes
them one insert.

Expressions and queries nest 256 levels deep at most, else `BuildError::TooDeep`. Conditions that join with `&` or
`|` in a loop stand in one list and do not nest.

## Pagination

- `query.paginate(page, per_page)?` gives `Pages`: run `rows()` and `count()`, and `finish(rows, total)` makes the
  `Page` with `total()` and `last_page()`.
- `query.simple_paginate(page, per_page)?` counts nothing. `rows()` asks for one row more than the page has, so
  `finish` takes what the database answered, uncut.
- `query.cursor_paginate(&keyset, per_page, token)?` starts at a row and not at a number, so a page far behind is as
  fast as the first. `Page::next()` and `previous()` are the tokens of the pages beside it. `finish` takes rows as
  `Row`; `Page::read::<T>()` turns them into a type.

`Keyset::new().descending(Users::created_at()).ascending(Users::id())` names the columns of the order. They have to
be typed columns, not `col(..)`, since the type is what a token is held to. Together they have to tell each two rows
apart, and none may be NULL. None may be an `enum` column of MySQL or MariaDB: those order it by the place of its
variants and compare it as a text. A query with an order or a limit of its own is a `PageError`. So is one whose rows
or keys are computed, by groups, `distinct_on`, an aggregate, a window function, or an alias with the name of a key,
since the condition of a cursor would change what is computed. Read such a query as a table,
`table(query.named("totals"))`. What raw SQL computes nobody checks.

A token comes from a client, so nothing trusts it: its length is bounded, it has to be one for these columns and this
order, and each value in it is read as one of the type of its column and then bound. SQLite, which holds one value in
several forms, gets it in the form its row had. A forged one leads to another page of the same query and to nothing
else, so the filters of the query, not the token, decide what a user may see.
It is not encrypted: whoever has it can read the values of the keys, so no key may be a secret. A token that is none
is `PageError::InvalidToken`. One case is left to `build`: a forged number that SQLite alone cannot hold is
`BuildError::UnfitValue` there, which answers a request as well.

## For a package that runs statements

What `rattlevel_database` can rest on, and what it owes:

- `Statement` holds `dialect()`, `text()`, and `parameters()`; `into_parts()` gives the last two by value. The
  placeholders are `$1`, `$2`, .. on PostgreSQL and `?` elsewhere, and the values stand in their order.
- `Parameters` is one enum of each driver in a `Vec`: `PostgresParameter`, `MySqlParameter` for MySQL and MariaDB,
  `SqliteParameter`. Each has the cases of its database alone, so a `match` over it is whole, and none loses
  anything.
- On PostgreSQL declare each parameter with `PostgresParameter::oid()`. It is 0 for a text, a document, and NULL,
  whose type the server infers from their place; so a text fits an enum of the server.
- The session is in UTC: PostgreSQL by `set time zone 'UTC'`, MySQL and MariaDB by `set time_zone = '+00:00'`. The
  parts of an instant, such as `created_at.date()`, are those the session shows. On MySQL and MariaDB its character
  set is `utf8mb4`. The quoting mode is free.
- `Truncate::build` and `Insert::build_split` give several statements, to run in their order on one connection.
- An answer goes into `Row::new(columns, values)`, with one `Columns` for all rows. A runner gives each value the
  case of `Value` that the type of its column names: `numeric` and `decimal` are `Decimal`, `json` and `jsonb` are
  `Json`, a `datetime` of MySQL and MariaDB is a `LocalDateTime`, which reads as an instant in UTC. What `Value` has
  no case for, such as an array, an infinite date, or a zero date of MySQL, goes in as the `Text` the server writes,
  so that reading it as another type is an `Err`. SQLite has five types of values and no more: they are `Null`,
  `BigInt`, `Double`, `Text`, and `Bytes`, whatever type the column declares.
- `Query::count()` and `exists()` answer one row with one column, `count` and `exists`.

## For a package of models

What `rattlevel_model` can rest on:

- A macro of a model writes what `table!` writes: a function for each column, whose body is
  `Expr::column(["users", "email"])` and whose type is `Expr<<T as FromValue>::Base>`, so a field of `Option<String>`
  declares a column of `String`; and the trait `Table` with the name and the columns.
- `#[derive(FromRow)]` reads a struct by the names of its fields, a tuple is read by the order of the columns. A name
  that two columns of a row share is `RowError::AmbiguousColumn` and never the last one, so eager loading by a join
  names its columns apart with `alias`.
- `IntoAssignments` turns a model into a row of `insert` or the change of `update`.
- `#[database(rename = "..")]` is the one attribute, on a field of a row, on a column of `table!`, and on a variant
  of a `DatabaseEnum`.
- `ToValue` and `FromValue` are the two ways of a type of the application. `Numeric`, `Textual`, `Dated`, `Timed`,
  and `Document` give its columns the operators of numbers, texts, dates, times, and JSON documents.
- A panic in a trait of the application ends the process, and with it every request it answers. So an implementation
  of `ToValue`, `FromValue`, or `FromRow` answers a value it cannot take with an error, `BuildError::InvalidValue` or
  `Value::unfit`, and holds no `unwrap`.
- `expression.in_table("alias")` moves a typed column to the alias of its table, for a table that is read twice.
- A `Query` is a value that can be cloned, so a scope is a function from `Query` to `Query`, and `when` applies one
  by a condition.

## Lawful traits

A public type that is a value derives `PartialEq`, `Eq`, `PartialOrd`, `Ord`, and `Hash` of
`std::lang::rust::native`, but:

- `Value`, `PostgresParameter`, `MySqlParameter`, `SqliteParameter`, `Parameters`, `Statement`, and `Row` hold
  floats, which equal by the loose `PartialEq` alone.
- `Decimal` has no order, since `1.10` and `1.1` differ in their digits and an order would have to call them equal.
- The builders, such as `Query`, `Expr`, `Raw`, and `Keyset`, are statements under construction and no values; they
  are `Clone` and `Debug`.

`Debug` of `Value`, of a parameter, and of `Json<T>` shows the kind and not the value, since a value may be personal.

## Left out

- The schema builder, which comes as a part of this package, and what runs a statement, which is another one.
- Arrays, ranges, and vectors, aggregates into a text or an array, named windows, and full text search on SQLite,
  whose index is a table of its own. `sql!` carries what is missing.
- `distinct on` and the other parts of the table above are not imitated by other SQL, since the imitation would read
  other rows or many more.
- A clock, and so `is_past` and its kind. `Posts::published_at().lt(now)` compares with an instant of the caller, and
  `lt(sql!("current_timestamp"))` with the clock of the database.

## License

Apache License 2.0, see [LICENSE](LICENSE).
