# @rattlebell/rattlevel_query

The query builder and the schema builder of rattlevel, for PostgreSQL, MySQL, MariaDB, and SQLite. It turns a query
into the text of a statement and, beside it, the values the statement binds, and a change of a table into the
statements that make it. It runs nothing: it does no IO, knows no driver, and awaits nothing. A value never becomes
part of the text of a query, a name is always quoted, and what a database cannot do is an `Err`, never a statement
that does something else.

That a value is bound, that each placeholder reads the value of its place, that a name and a text cannot leave their
quotes, that the text of a user holds no wildcard, that no row is lost between two pages, that a key, a date, a time,
and a decimal read back from their texts, and that a type reads back what it writes is proven, as "What is proven" says.
Of the public functions these alone are total so far:

- `quote_text`; `dialect`, `text`, `parameters`, and `into_parts` of a `Statement`; `len` and `is_empty` of its
  `Parameters`; `items` and `has_more` of a `Page`, and `last_page` of one with a count; `Columns::new` and
  `Row::value`; `new`, `any`, and `one` of a `Pattern`; and `parts` of a `Name`;
- `parse` and the `Display` of a `Uuid`, a `Ulid`, a `Decimal`, a `Date`, and a `Time`; `from_bytes` and `bytes` of both
  keys, `Uuid::version_4`, `Uuid::version_7`, and `Ulid::of_time`; `from_f64`, `to_f64`, and `scale` of a `Decimal`, and
  its `From` of an `i16`, an `i32`, an `i64`, and a `u64`; `new` of a `Date` and of a `Time`, what tells their fields,
  such as `year` and `hour`, `Date::of`, and `cut_instant`;
- `kind`, `is_stored_as`, `wrong_kind`, and `unfit` of a `Value`.

A `#[total]` caller cannot call the others yet.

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
  - the locks `RowLock::for_update()`, `for_no_key_update()`, and `for_share()`, each with `skip_locked()` or
    `no_wait()`. Beside the second one another transaction can still write a row that names a locked one by a foreign
    key. MySQL and MariaDB have no such lock, and take `for update`;
  - `is_distinct()`, `take_orders()`, and `take_limit()`, which tell and take out what stands in the query, for who
    wraps it;
  - `count()`, `aggregate(..)`, and `exists()`, the queries of these answers. Where one has to read the query as a table,
    as a limited one or a union with a condition around it, the table keeps the name of its first source without the
    schema, so typed columns still name its rows, also those with the schema: `log.entries.number` is written as
    `entries.number` there. In a query within it that has another source with the alias `entries`, the name is an `Err`;
  - `name_own_rows()`, by which `log.entries.number` around a union of `log.entries` means a row of the union also
    within another query of `log.entries`, where it means the row of that query else, and beside a join of raw SQL. A
    join of `log.entries` itself needs an alias there, since the database refuses the ambiguous name;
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
    `coalesce`, `abs`, and `+`, `-`, `*`, `/`, `%`. `bytes` gives the bytes of a text in UTF-8, which no collation
    compares.
  - `date`, `year`, `month`, `day`, `weekday` of a date, `time`, `hour`, `minute`, `second` of a time, and all of
    them of an instant.
  - `json()`, then `at(key or index)` as often as needed, and `as_text`, `as_integer`, `as_number`, `as_bool`,
    `length`, `is_present`, or `contains(item)`.
  - `count`, `count_distinct`, `min`, `max`, `sum`, `average`, `count_rows()`, each with `filter_rows(condition)`.
  - `row_number()`, `rank()`, `dense_rank()`, `percent_rank()`, `cumulative_distribution()`, `ntile(buckets)`, `lag`,
    `lead`, `first_value`, `last_value`, `nth_value`; they and each aggregate take `over(Window)`.
  - `asc`, `desc`, then `nulls_first` or `nulls_last`; `case_when(condition, result)`; `search(columns, text)`.
- `set! { name: value }` is a row of an insert or the change of an update, as `Assignments`; `Expr::set(value)` is
  one `Assignment` of a typed column, which tells its `column()` and, where it is no expression, its `value()`. A struct
  with `#[derive(IntoAssignments)]` is such a row or change too; see "A struct as a row".
- `Insert`: `or_ignore()`, `on_conflict(key)` and then `update(columns)`, `set(assignments)`, or `ignore()`,
  `returning`, `build`, `build_split`. `Update` and `Delete`: `returning`, `build`. `Truncate`: `restart_identity`,
  and a `build` that gives a list.
- `sql!` and `Raw`: see "Raw SQL".
- `table!` and the trait `Table`, the derives `FromRow`, `IntoAssignments`, and `DatabaseEnum`, the traits `ToValue` and
  `FromValue`, and `Statement`, `Parameters`, `Row`, `Columns`, and `Value`: see "For `rattlevel_database`".
- The module `schema`: see "The schema".
- `Date`, `Time`, `Decimal`, `Uuid`, `Ulid`, and `Json<T>`, the values neither std nor `@rattlebell/datetime` and
  `@rattlebell/timezone` have. The first five go into a document as their text, which `parse` reads. `Json<T>` holds a
  document in a column and has no form in another document: its content goes there. The package makes no random bytes:
  you bring those of `Uuid::version_4`, and those of `Uuid::version_7` and `Ulid::of_time` with the time by which the
  keys sort. `Date::of(time)` is the day of a `DateTime` in UTC.
- `BuildError`, `PageError`, `RowError`, `ValueError`, `DecimalError`, `UuidError`, `UlidError`, and
  `schema::PresentTableError`, each a `std::error::Error`. They name tables, columns, features, and types, never a
  value, so their texts may stand in a log.

The calls take what they get, and `build` answers the first thing that is wrong. `Dialect::supports(Feature)` tells
before what a database lacks.

## The two layers

`col("votes")` is an `Expr<Dynamic>` and takes any value beside it; the database says whether it fits.
`Users::votes()` is an `Expr<i32>` and takes an `i32`, an `Option<i32>`, an `Expr<i32>`, an expression of `Dynamic`,
raw SQL, or a query with one value. Anything else is an error of the compiler. The two mix, and `as_type::<U>()`
changes the type of an expression with nobody to check it.

- A typed column is a function, `Users::votes()`, and no constant.
- A text that names a table or a column is split at its dots, `users.email`. An array gives the parts as they are,
  for a name that holds a dot: `col(["users", "e.mail"])`. No text is a wildcard, an alias, or a function: those are
  `star()`, `alias`, and the functions above.
- `eq(None)` is `is null` and `ne(None)` is `is not null`. `is_in` of an empty list is `1 = 0`, and a `None` in the
  list finds NULL.
- `/` and `%` leave the fraction out between columns of integers and keep it between those of `f64` or `Decimal`, on
  each database. Between columns of `Dynamic` they do what the database does with the types it finds there.
- In `like` a `%` or `_` of a text is that character; wildcards are `Pattern::any()` and `one()`.
- `Users` as a table is read with its columns by name in place of `*`.

## A struct as a row

```rust
use rattlebell__rattlevel_query::{table, Dialect, IntoAssignments};

table! { pub struct Posts("posts") { id: i64, title: String, body: Option<String> } }

#[derive(IntoAssignments)]
#[database(columns = Posts)]
struct EditPost {
    title: String,
    #[database(optional)]
    body: Option<Option<String>>,
}

let edit = EditPost { title: String::from("Two"), body: None };
let update = table("posts").filter(Posts::id().eq(1)).update(edit);
assert_eq!(update.build(Dialect::Sqlite).unwrap().text(), "update `posts` set `title` = ? where `posts`.`id` = ?");
```

Each field sets the column that the function of its name on `Posts` gives. A field without such a function does not
compile, nor does one of another type. `None` is NULL, unless `#[database(optional)]` stands on the field: then `None`
leaves the column out, and an `Option<Option<T>>` tells NULL, `Some(None)`, from a column that stays as it is. The rows
of one insert have the same columns, so a struct with such a field is for an update.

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
| `Ulid` | text of 26 characters | text of 26 characters | text of 26 characters |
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
`Err`. A column holds a `Ulid` in upper case, and a text in lower case there is an `Err`, since no comparison with the
key would find it.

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
| `returning` beside an alias of the changed table, or of a column of a joined one | SQLite, which knows the changed table alone there |
| the key of an upsert, unless `or_any_unique()` says that any key may count | MySQL, MariaDB |
| an outer join in an update or a delete, its order, and its limit | PostgreSQL, SQLite |
| a join in a delete | SQLite |
| full text search, and `contains` of a JSON array or object | SQLite |
| `%` between columns of `f64` or `Decimal`, and a zero byte in a pattern | SQLite, which would cut both |
| `unsigned`, and `first` and `after` of a column | PostgreSQL, SQLite |
| `generated_virtual`, and `change` into a generated column | PostgreSQL |
| `comment` of a column, `geometry`, and the indexes `full_text` and `spatial` | SQLite |
| an index over an expression | MariaDB |
| `bytes` of a text in an index or a generated column | PostgreSQL |
| `ReferenceAction::SetDefault` | MySQL, MariaDB, which would take it and not carry it out |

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
- MySQL and MariaDB take no two columns of one name in a query that another one reads as a table. `count()` leaves out
  or renames such columns, and an insert from a query renames them, but not the ones behind a `star()`, such as one over
  a join of two tables with an `id`, nor those of a side of a union, whose names the rows show. Name the columns, with
  an `alias`.
- Behind `returning` SQLite knows the changed row by no schema, so there `log.entries.number` is written without it. In
  a query of that list the name means the changed row only where the query, and each one around it, reads no table
  `entries` and no raw SQL without an alias. A table of that name keeps the schema, as raw SQL does: the name is then a
  column of what the query reads, or an error of SQLite. Where another source has the alias `entries`, it is an `Err`.
  Give the source another alias to reach the changed row.
- A name longer than the database keeps is an `Err`: 63 bytes on PostgreSQL, 64 characters on MySQL and MariaDB. So is
  one that these two do not take as it is: with a character beyond U+FFFF, such as an emoji, which MySQL would write as
  a `?` and MariaDB refuses; on MariaDB one that begins with `#mysql50#`, since `#mysql50#users` is the table `users`
  there; and the `alias` of a selected column that begins with a blank or a control character, which they cut off.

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
on SQLite. Bind such a literal: `{"12:30"}`. Texts right beside each other count as one, also those of two `Raw`.

Where a value or an expression and a text beside it would be read as one, a blank comes between them. On PostgreSQL
`sql!({1} "0")` is `$1 0` and not the tenth parameter, and `sql!("limit" {1})` is `limit $1` and not the name `limit$1`.
On MySQL and MariaDB `sql!({1} "and")` is `? and`, since they refuse `?and`. On each database
`sql!("5 -" {..[-col("votes")]})` is `5 - -"votes"` with its own quotes, and not a 5 with a comment behind it. In a
definition, where a value is a literal, `sql!("votes < " {1} "0")` is `votes < 1 0`, which the database refuses, and not
the bound 10.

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

`Page::map` changes each item. Where the new items come from the database, `Page::with_items(items)` gives the same page
with them.

`Keyset::new().descending(Users::created_at()).ascending(Users::id())` names the columns of the order. They have to
be typed columns, not `col(..)`, since the type is what a token is held to. Together they have to tell each two rows
apart, and none may be NULL or bytes, such as a UUID that its column holds as 16 bytes: `finish` answers `UnfitKey`
there. None may be an `enum` column of MySQL or MariaDB: those order it by the place of its variants and compare it as
a text. A query with an order or a limit of its own is a `PageError`. So is one whose rows or keys are computed, by
groups, `distinct_on`, an aggregate, a window function, or an alias with the name of a key, since the condition of a
cursor would change what is computed. Read such a query as a table, `table(query.named("totals"))`. A union is read as
one by itself. What raw SQL computes nobody checks.

A token comes from a client, so nothing trusts it: its length is bounded, it has to be one for these columns and this
order, and each value in it is read as one of the type of its column and then bound. SQLite, which holds one value in
several forms, gets it in the form its row had. A forged one leads to another page of the same query and to nothing
else, so the filters of the query, not the token, decide what a user may see.
It is not encrypted: whoever has it can read the values of the keys, so no key may be a secret. A token that is none
is `PageError::InvalidToken`. One case is left to `build`: a forged number that SQLite alone cannot hold is
`BuildError::UnfitValue` there, which answers a request as well. A release of this package can give the tokens another
form, and one of the form before is `InvalidToken` too: start at the first page again.

## The schema

The module `schema` builds the statements that make, change, and read tables.

```rust
use rattlebell__rattlevel_query::schema::{alter, big_integer, create, foreign_key, id, string, timestamp, unique};
use rattlebell__rattlevel_query::schema::{Change, ReferenceAction};
use rattlebell__rattlevel_query::{BuildError, Dialect};

let users = create("users")
    .add(id("id"))
    .add(string("email", 255))
    .add(big_integer("team_id").nullable())
    .add(timestamp("created_at").default_now())
    .add(unique("email"))
    .add(foreign_key("team_id", "teams.id").on_delete(ReferenceAction::SetNull));
let plan = users.build(Dialect::MySql).unwrap();
assert_eq!(
    plan.statements()[0].text(),
    "create table `users` (`id` bigint not null auto_increment primary key, `email` varchar(255) not null, \
     `team_id` bigint, `created_at` datetime(6) not null default current_timestamp(6), \
     unique index `users_email_unique` (`email`), constraint `users_team_id_foreign` foreign key (`team_id`) \
     references `teams` (`id`) on delete set null)"
);

let change = alter("users").drop_constraint("users_team_id_foreign").rename_column("email", "mail");
assert_eq!(change.build(Dialect::Postgres).unwrap().statements().len(), 2);
// SQLite builds the table anew for it, and has to know the table for that.
assert_eq!(change.build(Dialect::Sqlite), Err(BuildError::NeedsPresentTable));
```

- `create(table)`, `alter(table)`, `rename(table, name)`, `drop(table)`, and `drop_if_exists(table)` each start a
  `Change`, whose `build(dialect)` gives a `Plan`.
- `add` takes a part of a table: a `Column`, an `Index`, a `ForeignKey`, or what `id(name)`, `primary_key(columns)`,
  and `check(name, condition)` make. `alter` has `change(column)`, `rename_column`, `drop_column`, `drop_index`,
  `drop_constraint`, and `drop_primary_key` besides. Its steps run in their order.
- `index`, `unique`, `full_text`, and `spatial` make an index, and `foreign_key(columns, targets)` one that takes
  `on_delete` and `on_update`. Each has a name by itself, of the table, the columns, and the kind, such as
  `users_email_unique`, or the one of `named`. A name longer than the database keeps is an `Err` and not cut.
- `tables(dialect)`, `columns(table, dialect)`, `indexes(table, dialect)`, and `foreign_keys(table, dialect)` are the
  statements that read the present schema. `ColumnRow`, `IndexRow`, and `ForeignKeyRow` read their rows. `tables` leaves
  out what an extension of PostgreSQL keeps for itself, and what a virtual table of SQLite stands on.
- `objects(dialect)` reads everything in the schema that is dropped by itself, as an `ObjectRow` each: the tables and
  the views, on MySQL and MariaDB also the functions, the procedures, the events, and the sequences, and on PostgreSQL,
  for every schema on the search path, also the materialized views, the foreign tables, the sequences, the types, and
  the routines. What goes with another object is left out, such as a partition, and what belongs to an extension.
- `drop_objects(&rows, dialect)` is the `Plan` that removes them all, whatever points from one to another. On PostgreSQL
  goes with each what rests on it.

### Columns

A column holds no NULL without `nullable()`. Its type is the one of its values, so a `default(..)` of another type
does not compile; raw SQL stands there as an expression, such as `default(sql!("gen_random_uuid()"))`.

| Function | PostgreSQL | MySQL and MariaDB | SQLite |
| --- | --- | --- | --- |
| `id` | `bigint`, an identity | `bigint auto_increment` | `integer primary key autoincrement` |
| `small_integer`, `integer`, `big_integer` | `smallint`, `integer`, `bigint` | `smallint`, `int`, `bigint` | `integer` |
| `real`, `double` | `real`, `double precision` | `float`, `double` | `real` |
| `decimal(name, digits, fraction_digits)` | `numeric` | `numeric` | `numeric`, a float |
| `boolean` | `boolean` | `boolean`, 0 or 1 | `boolean`, 0 or 1 |
| `string(name, length)`, `fixed_string(name, length)` | `varchar`, `char` | `varchar`, `char` | the same, of any length |
| `text`, `binary` | `text`, `bytea` | `longtext`, `longblob` | `text`, `blob` |
| `uuid` | `uuid` | `char(36)` of ASCII | `text` |
| `json` | `jsonb` | `json` | `text` |
| `enumeration::<T>` | `text` with a check | `enum` | `text` with a check |
| `date`, `time`, `local_date_time` | `date`, `time(6)`, `timestamp(6)` | `date`, `time(6)`, `datetime(6)` | `text` |
| `timestamp` | `timestamptz(6)` | `datetime(6)` in UTC, as their `timestamp` ends in 2038 | `text` |
| `geometry(name, kind, reference_system)` | `geometry` of PostGIS | the type of the kind | none |
| `custom(name, sql!("inet"))` | as it stands | as it stands | as it stands |

The modifiers are `nullable`, `default`, `default_now`, `generated_stored`, `generated_virtual`, `comment`, `unsigned`,
`collation`, `exact`, and in a change `first` and `after`.

- `exact` compares a text by its bytes, so `Add` is not `add`: `string("key", 40).exact()`. It names `utf8mb4_0900_bin`
  on MySQL and `utf8mb4_nopad_bin` on MariaDB, and nothing on the others, which do so by themselves. The last of
  `exact` and `collation` counts. On a `fixed_string` it is an `Err`, since most databases do not tell the texts of a
  `char` apart by the blanks at their ends.
- A definition takes no parameter, so a value in it stands in the text as a literal, in a form that means the same in
  each quoting mode of the server. On PostgreSQL a number in an expression has the type its parameter would have, such
  as `cast(2 as numeric)`. MySQL and MariaDB write the expression of a check, a generated column, or a default of a
  long value anew, and read it in the mode of whoever opens the table. There a text with a quote, a backslash, or a
  line break stands in hexadecimal digits. What raw SQL quotes itself stays as it is: hand it a value instead,
  `sql!("lower(" {"it's"} ")")`.
- What a database would change is an `Err`: on MySQL and MariaDB a comment with a backslash, which has no form that
  each mode reads alike, and a text of an enum with a blank at its end, which they cut off.
- PostgreSQL does not see that a number given by hand counts for `id`. After such rows its next number has to be set.

### Changes

- `change(column)` states the whole column: a default, a comment, or a `nullable` it does not name again is gone. The
  database converts the present values as an assignment does, so PostgreSQL refuses a text that becomes an integer.
  `sql!` carries a change with `using`. A stored column that becomes a plain one keeps its values; MySQL and MariaDB
  refuse that change of a virtual one.
- A new column needs `nullable` or a default where the table has rows. PostgreSQL and SQLite refuse it without; MySQL
  and MariaDB fill in 0 or an empty text.
- Each step is a statement of its own. MySQL and MariaDB commit each, so a change that fails there leaves the steps
  before the failure.
- `rename` and `rename_column` keep the names of the indexes and constraints. So `drop_primary_key` of PostgreSQL,
  which drops `<table>_pkey`, does not find the key after a `rename`, and a `change` of an enum, which drops
  `<table>_<column>_enum`, does not find the check after either: `drop_constraint` does, by the old name. Within one
  `alter` a `change` behind a `rename_column` finds it. Drop it before another column takes the old name, or a later
  `change` of that one drops it.
- SQLite makes in place what it can: a new index, a new column that is nullable or has a plain value as its default, a
  new name, and what `drop_column` and `drop_index` remove. For the rest the plan builds the table anew beside the old
  one, copies the rows, drops the old one, and gives the new one its name, as the documents of SQLite tell it. Each
  index keeps its place among the steps. Every definition no step names stays word for word, also one of another tool,
  but for the name of the table before a column, as in `check (users.age > 0)`: it goes, since the table that is built
  has another one. The indexes, the triggers, the views, and the last number that `autoincrement` gave out stay. The
  table that is built is `<table>_rebuilt`, so none may have that name.
- An `Err` there is: a constraint in the definition of a column itself, such as `unique`, where a `change` would lose
  it (`InlineConstraint`); a name the table does not have (`NotInPresentTable`); and a step that builds the table anew
  behind a `rename_column`, whose new name the kept definitions do not know. Put the new name last.
- `drop` on SQLite deletes no row that points to the table. The check of its plan finds such a row, where the others
  refuse the drop. With `cascade()` no database refuses it: PostgreSQL drops what rests on the table with it, such as a
  view or the foreign key of another table, and on the others such a key points nowhere from then on.

## For `rattlevel_database`

What the package that runs the statements and holds the models can rest on, and what it owes:

- `Statement` holds `dialect()`, `text()`, and `parameters()`; `into_parts()` gives the last two by value. The
  placeholders are `$1`, `$2`, .. on PostgreSQL and `?` elsewhere, and the values stand in their order.
- `Parameters` is one enum of each driver in a `Vec`: `PostgresParameter`, `MySqlParameter` for MySQL and MariaDB,
  `SqliteParameter`. Each has the cases of its database alone, so a `match` over it is whole, and none loses
  anything.
- On PostgreSQL bind each parameter as the type that its case names, but a text, a document, and NULL without a type:
  the server infers it from their place, so a text fits an enum of the server. A time and a local date and time have
  their type in the text of the statement, `$1::time` and `$1::timestamp`, for a client that has no value for them and
  binds their text.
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
- `Statement::is_locking()` tells whether a query locks rows, also by a query within it. A replica refuses such a
  statement. What raw SQL does, nobody can tell.
- A `Plan` runs on one connection: the statements of `before()`; in one transaction those of `statements()` and of
  `checks()`, where a row in the answer of a check is a fault that rolls the transaction back; and at the end, also
  after a failure, those of `after()`. PostgreSQL has `statements()` alone. A plan of SQLite that builds a table anew or
  drops one, and `drop_objects` and `cascade` on MySQL and MariaDB too, switch the foreign keys off for the change and
  leave them on, so a runner that wants them off sets them again. SQLite does that in no transaction. Its check reads
  the whole schema, so it also answers a row that pointed nowhere before the change.
- `Plan::has_new_name()` tells that the table or a column has another name behind the change. The database writes it
  into every other table that points there, so a present table that was read before counts no longer.
- A runner that puts several changes into one transaction asks each by `Change::should_switch_foreign_keys(dialect)`
  before it begins. Where one says so, the statements of `switch_foreign_keys(dialect, false)` run ahead of the
  transaction, in place of each `before()`. At the end, outside the transaction and after a failure too, run those of
  `switch_foreign_keys(dialect, true)` and `after()` of every plan that was built, which also sets back what no
  rollback of SQLite takes back. `Feature::SchemaInTransaction` is lacking where a change of the schema commits the
  transaction it stands in.
- MySQL prepares no statement that makes or drops a function, a procedure, or an event, and answers the error 1295. So a
  driver for it sends a statement without parameters as a query, or does so after that error. `drop_objects` gives such
  statements.
- Call `build(dialect)` of a `Change` first. On `BuildError::NeedsPresentTable`, run the statement
  `present_table(change.table())` on the same connection, read its rows with `PresentTable::from_rows`, and call
  `build_with(&present)`. Where several processes change a schema, lock it before that read: a change between the
  read and the plan would be undone.
- A macro of a model writes what `table!` writes: a function for each column, whose body is
  `Expr::column(["users", "email"])` and whose type is `Expr<<T as FromValue>::Base>`, so a field of `Option<String>`
  declares a column of `String`; and the trait `Table`, whose functions `table()` and `columns()` tell the name and the
  columns of the type without a value of it. The hidden macros `__table_columns!` and `__row_reader!`, which `table!`
  and `FromRow` call, write both and the reading of a row for a struct that stands already, by names the caller resolved.
- `#[derive(FromRow)]` reads a struct by the names of its fields, a tuple is read by the order of the columns. A name
  that two columns of a row share is `RowError::AmbiguousColumn` and never the last one, so eager loading by a join
  names its columns apart with `alias`.
- `IntoAssignments` turns a struct into a row of `insert` or the change of `update`. `Assignment::column()` and
  `value()` tell what it sets, so that a runner can look at a row before it writes it. The value is `None` where the
  database computes it. `Value::is_stored_as(&other)` tells whether a column holds two values as one, such as an `Int`
  and a `BigInt` of the same number, which `==` tells apart.
- `#[database(rename = "..")]` stands on a field of a row, on a column of `table!`, and on a variant of a
  `DatabaseEnum`; `#[database(columns = ..)]` on a struct with `#[derive(IntoAssignments)]`, and `#[database(optional)]`
  on a field of it. Any other word there does not compile. The hidden macro `__database_words!` reads the attribute for
  each of them, and for the macro of a model too. A field `r#type` stands for the column `type`; a variant with such a
  name takes a `rename`.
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

- `Value`, `PostgresParameter`, `MySqlParameter`, `SqliteParameter`, `Parameters`, `Statement`, `Row`, and
  `schema::Plan` hold floats, which equal by the loose `PartialEq` alone.
- `Decimal` has no order, since `1.10` and `1.1` differ in their digits and an order would have to call them equal.
- The builders, such as `Query`, `Expr`, `Raw`, `Keyset`, and `schema::Column`, are statements under construction and
  no values, and neither is `schema::PresentTable`, which only a plan reads; they are `Clone` and `Debug`.

`Debug` of `Value`, of a parameter, and of `Json<T>` shows the kind and not the value, since a value may be personal.

## What is proven

`bell check` proves of each `Statement`, for all inputs:

- **A value is bound.** Where a statement defines nothing, as a query does not, its text is written of four kinds of
  pieces: SQL in which its database reads no parameter, names in their quotes, texts in their quotes, and one
  placeholder for each parameter. A value becomes the parameter that "Values" names, behind the others, and its
  placeholder joins the text, or it is `UnfitValue` where the database cannot hold it.
- **The placeholders and the parameters agree**, in number and in order: the placeholders stand in the text one behind
  the other, as the parameters do in their list, and the parameters have the form of the database. On PostgreSQL the
  first placeholder is `$1`, the second `$2`, and so on, with the type of a time or of a local date and time behind it;
  elsewhere each is a `?`.
- **Two pieces beside each other stay two.** A blank keeps them apart where they would be read as another parameter or
  as none, as one word or number, as one operator or the begin of a comment, or as one text or name in quotes. So a
  placeholder stays the one it is, whatever stands beside it.
- **Raw SQL makes no parameter.** A mark in it is `ParameterMark`, so raw SQL shifts no value.
- **In a definition a value is a literal**, and the statement has no parameter. Of each value but a float it is exactly
  the one that `specs/Literal.antt` states: a date, a time, and a UUID are their own text in its quotes, on PostgreSQL
  with a cast to their type. A float is some text in its quotes there.

And of the names and the texts in quotes:

- **A name is read back as that one name.** Each part of a name stands between the quotes of its database, `"` on
  PostgreSQL and the backtick elsewhere, with each such quote in it written twice. The database reads this as the one
  name that was given, neither cut nor changed, whatever stands behind it but another such quote.
- **A name that the database would cut or change is an `Err`.** The contract leaves one right answer for each name:
  `EmptyName`, `ZeroByteInName`, `NameTooLong`, or `UnfitName`, the first of them that applies, or the name in its
  quotes. For the alias of a selected column this counts the marks that MySQL and MariaDB cut off its front.
- **The literal of a text is read back as that one text**, in each quoting mode of the server: with
  `standard_conforming_strings` or without on PostgreSQL, and with `NO_BACKSLASH_ESCAPES` or without on MySQL and
  MariaDB. `quote_text` returns exactly this literal, or `UnfitValue` for a text with a zero byte on PostgreSQL and
  SQLite.
- The literal of a text in an expression that MySQL or MariaDB keeps, and that of a text of an `enum`, have exactly the
  form that `specs/Literal.antt` states.

Of the pages:

- **A token from a request becomes typed values or `InvalidToken`, and nothing else.** One that is read has 4,096 bytes
  at most, has the fingerprint of these columns in this order and these directions, and holds one value for each key.
  Each is bound, and never a name or SQL. Whatever the text is, taking it apart ends, and without a panic.
- **The tokens of a page come from its own rows.** `next()` holds what the last item of the page has in the keys, and
  `previous()` what the first one has, each exactly where there is such a page. `finish` fails only over such a row:
  with `Row` where it has no value or several for a key, with `TokenTooLong` where its token is too long, and with
  `UnfitKey`, which names the column of a key. Which values are unfit, the doc of the error says and no proof.
- **A token gives back what was written into it**: the way it leads, and the value of each key. A boolean and a text
  come back as the database answered them, and an integer as one of the same number. The fingerprint is the CRC-32 of a
  text that no other keys have.
- **The condition behind a token holds for exactly the rows that come later** in the order of the keys, each with its
  direction. The bound on the first key, by which an index finds the page, takes no row away. So two pages by a cursor
  share no row and none is lost between them, in both ways, where the keys tell each two rows apart and none is NULL.
- **A page by its number starts at the row it should.** `(page - 1) * per_page` rows lie before it, in an `i64`, and
  every other page is `EmptyPage`, `OwnLimit`, `PageZero`, or `PageTooFar`, the first of them that applies.
  `last_page()` is the total by the size of a page, rounded up, and 1 at least.
- **A page holds `per_page` items at most**, by `simple_paginate` and by a cursor: the first of those that were
  answered, in the order of the keys. `has_more()` says whether a page follows. With a count, that is where a later page
  exists. Without one, it is where more rows were answered than the page holds, and for a page before a token, where the
  page has an item.
- **A `Row` has a value for each column.** `value(name)` is the one of this name, `MissingColumn` where there is none,
  and `AmbiguousColumn` where there are several.

And of the conditions of a query:

- **The text of a user holds no wildcard.** The pattern that is written for `like`, with the escape `!`, and the one for
  `glob` on SQLite take exactly the texts that the parts of the `Pattern` say. `Pattern::containing(text)` finds each
  text that holds `text` and no other, whatever signs it has, and `starting_with` and `ending_with` do so too.
- **`is_in` finds the items of its list**, NULL exactly where the list has a `None`, and nothing where it is empty. In
  the logic of SQL, a list of conditions under `all` holds where each does, and under `any` where one does. Of no
  condition `all` holds and `any` does not.
- **The depth of a tree is its true height**, of an expression and of a query within one, and 256 at most. A deeper one
  is `TooDeep`. What a loop joins with `&`, `|`, or `concat` gets longer and not deeper.

And of the values:

- **A key, a decimal, a date, and a time read back as themselves.** What `Display` writes of a `Uuid`, a `Ulid`, a
  `Decimal`, a `Date`, or a `Time`, its `parse` reads as the same value: a decimal with its sign, each digit, and its
  scale, so `1.10` stays `1.10`. For every other text there is one right answer too, and an `Err` only for one that is
  the text of no such value. A key is read in upper and in lower case, and a decimal with zeros in front.
- **A later key is greater.** That holds for `Uuid::version_7` where the times differ by the 4,096th part of a
  millisecond, and for `Ulid::of_time` where they differ by a millisecond, whatever the random bytes are, in the order
  of the 16 bytes. A time before 1970 counts as 1970. The texts of two ULIDs have the order of the ULIDs. The version
  and the variant of a UUID stand where RFC 9562 puts them, and `version_4` keeps every other bit it got.
- **A date and a time hold what they were made of.** `new` gives the fields it got, or the error of the first one out of
  its range, and `Date::of` the day of an instant in UTC.
- **A time is cut to its microsecond, and nothing else of it changes.** What `cut_instant` gives, and what each database
  gets of an instant, a local date and time, or a time, is the last whole microsecond that is not after it, also before
  1970. A second cut changes nothing.
- **Each value is bound as "Values" says**, and the contract names the parameter: the text of a UUID on MySQL, MariaDB,
  and SQLite, and the one of a date, a time, and an instant on SQLite. A decimal is an integer on SQLite exactly where
  it is a whole number of an `i64`.
- **A number that does not fit is refused and never cut.** A `u64` beyond an `i64` is `BeyondBigInt` on SQLite, and a
  decimal of over 65 digits `TooManyDigits` on MySQL and MariaDB. An integer that the type it is read as does not hold
  is `Unfit`. Only a float is rounded, where SQLite gets a decimal as one or a number is read as one: see "Not proven"
  below.
- **What a type writes, it reads back as the same value.** `ToValue` and `FromValue` of the integers, `bool`, `String`,
  bytes, `Uuid`, `Ulid`, `Date`, `Time`, `LocalDateTime`, `DateTime`, `Decimal`, and a document of `rattlebell__json`,
  and of an `Option` of each, state which `Value` the type becomes, from which kinds it is read, and as what. Every
  other kind is `WrongKind`, and a value of the right kind that the type does not hold is `Unfit`. A document that nests
  deeper than 128 could not be read again, so it is `BuildError::InvalidValue` where it is written. The laws on a
  document ask that it is valid, as each one is that `rattlebell__json` parses or builds.
- **`Value::is_stored_as` tells what a column holds as one**: two integers of one number whatever their width, two
  decimals of one number whatever their scale, two times with one cut, and else two values that are the same. Of two
  floats it states nothing.

The contracts stand beside the functions in `src/`, in the words of `specs/`: what a statement is made of in
`Writer.antt`, what a value becomes in `ValueParameter.antt`, which text a database reads as a parameter in
`Dialect.antt`, how it reads a name and a text in quotes in `Lexer.antt`, which texts it takes for a pattern in
`TreePattern.antt`, for which rows a condition holds in `Condition.antt`, and what a token is in `PageToken.antt`. Of
the values, the keys stand in `ValueKeyType.antt`, `ValueUuid.antt`, and `ValueUlid.antt`, a date, a time, and the cut
in `ValueDate.antt`, a decimal in `ValueDecimal.antt`, what a type writes and reads in `ValueConvert.antt`, and when two
values are stored as one in `Value.antt`. `lemmas/Laws.antt` holds what follows for the proofs of a caller. Import it
from `Rattle.rattlebell__rattlevel_query.specs.Lemmas.Laws`:

- `placeholder_for_each`, `placeholders_in_order`, and `placeholder_stands` of the parameters, and `no_other_mark` of
  the SQL between them;
- `behind_apart`, `placeholder_apart`, `number_ends`, and `quotes_end` of what stands beside a piece;
- `name_reads_back`, `column_alias_reads_back`, and `text_reads_back` of what stands in quotes;
- `like_means_its_parts` and `glob_means_its_parts` of each written pattern, `containing_holds`, `starting_with_starts`,
  and `ending_with_ends` of the texts that the parts of these three take, and `like_finds_held` and `glob_finds_held` of
  both for `Pattern::containing`;
- `uuid_reads_back`, `ulid_reads_back`, `later_uuid_is_greater`, `later_ulid_is_greater`, and `ulid_texts_in_order` of
  the keys;
- `date_reads_back`, `time_reads_back`, and `parts_read_back` of the texts of a date, a time, and an instant,
  `local_text_reads_back` and `instant_text_reads_back` of the text that SQLite holds of a `LocalDateTime` and of a
  `DateTime`, and `cut_is_instant`, `cut_is_not_later`, `cut_is_greatest`, and `cut_twice` of the cut to microseconds;
- `decimal_reads_back` of the text of a decimal, and `whole_reads_back` of one that is made of an integer;
- of what `ToValue` writes and `FromValue` reads, `signed_comes_back` and `unsigned_comes_back` of an integer type with
  a sign and without, one of each other type, such as `uuid_comes_back` and `decimal_comes_back`, and
  `option_comes_back`, with `document_is_written` of the depth up to which a document is written.

The other laws there are for a reader alone. They speak of types and words that are private to the package, and can
change with them. The main ones are `all_means`, `one_means`, and `among_means` of a list, `behind_means` of the
condition behind a token, `next_page` and `previous_page` of the rows on both sides of it, `next_goes_on` and
`previous_goes_back` of the row that the token of a page comes from, `reads_what_was_written` and `same_keys` of the
token, and `shortest_same` of a decimal without the zeros at its end.

Not proven:

- That `specs/Lexer.antt` and `specs/Dialect.antt` say what each database does. They follow the manuals, and the tests
  run hostile names and texts against all four. Of the pieces beside each other they run three there: a word behind a
  value, a minus behind a minus, and a name behind `u&`. What other bytes mean beside each other no test asks.
- That raw SQL closes each quote and each comment that it opens. Where it does not, the database reads the placeholder
  behind it as a part of that text.
- That each method hands a value on as a value, and that a query asks what its methods say: which SQL, which name, and
  which text in quotes stands at a place. The only texts in quotes that a query takes are the path into a document and
  the language of a search. So `cursor_paginate` states nothing either: that its query has the condition behind the
  token, the order of the keys, and a limit of one row more than the page has, the tests hold.
- That the server reads the statement as UTF-8. In another character set of the connection, such as GBK, a byte of a
  character can be a quote or a backslash.
- What a literal means beside another one. PostgreSQL, MySQL, and MariaDB join two that follow each other, so SQL behind
  a literal must not begin with one.
- What the text of a definition holds as a whole. To build a table anew on SQLite, it takes the definitions as SQLite
  wrote them, and `drop_objects` the arguments of a routine as PostgreSQL wrote them. Both stand as they are.
- Which text a float has in a definition, since std states nothing of it. On MySQL, MariaDB, and SQLite it has no quotes
  either, so nothing at all is said of it there. For the same reason no proof says which number `Decimal::from_f64`,
  `to_f64`, and a decimal that is read from a float give, only that NaN and the infinities give no decimal. Nor does one
  say which float SQLite gets for a decimal that is no whole number of an `i64`: only that it gets a float or that the
  decimal is `TooManyDigits`. The tests hold both.
- As which number an `f32` or an `f64` is read, but for an `f64` out of a `Double`, which is the same one. The proofs
  say only from which kinds they are, and with which error one is refused.
- That a token gives back a float, a decimal, a UUID, a date, or a time as the value of the row. The proofs say how each
  is written there, and the tests hold that it is read as the same value.
- What `FromValue` and `ToValue` of a type of the application make of a value, and those of `Json<T>` and of an enum
  with `#[derive(DatabaseEnum)]`, which rest on the `Serialize`, the `Deserialize`, and the variants of the application.
  Nor that a `to_value` or a `from_value` ends and does not panic, which the traits do not ask, since an application
  fills them in. Each value of a token goes through them. All that takes the token apart before them is total. That a
  `Json<T>` of 128 levels comes back and a deeper one is `InvalidValue`, the tests hold.
- The form of a `Uuid`, a `Ulid`, a `Decimal`, a `Date`, and a `Time` in a document, by their `Serialize` and
  `Deserialize`.
- That a database answers the rows of a page in the order of the keys, that its comparison of two values turns around
  where they change places, and that its `order by` and its `<` agree, which they do not for an `enum` column of MySQL
  and MariaDB. The laws on two pages start from there. What a collation takes for the same character, they leave to it.
- Which SQL is written for a tree: the proofs say what its conditions mean and that its values are bound, and the tests
  hold the text of each.
- That 256 levels fit the stack, which a test holds.
- That the columns of a query that is read as a table end up with names of their own, and that finding them ends. Only
  that it nests the query no deeper is proven.

## Left out

- What runs a statement or a plan, which is another package.
- Of a schema: comments and options of a table, partial indexes, a length of a column in an index, `if not exists`,
  `on update current_timestamp`, schemas, views, triggers, and routines. A direction stands in an index as raw SQL,
  `index(sql!("created_at desc")).named("newest")`, and `sql!` is a statement for the rest.
- Arrays, ranges, and vectors, aggregates into a text or an array, named windows, and full text search on SQLite,
  whose index is a table of its own. `sql!` carries what is missing.
- `distinct on` and the other parts of the table above are not imitated by other SQL, since the imitation would read
  other rows or many more.
- A clock, and so `is_past` and its kind. `Posts::published_at().lt(now)` compares with an instant of the caller, and
  `lt(sql!("current_timestamp"))` with the clock of the database.

## License

Apache License 2.0, see [LICENSE](LICENSE).
