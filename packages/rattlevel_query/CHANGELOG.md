# Changelog

What changed for a user of `rattlebell__rattlevel_query` in each release, the newest first.

## 0.2.1

### Features

- prove that a value is bound and a name and a text stay in their quotes (#124)

### Fixes

- refuse a name that MySQL or MariaDB takes for another one or not at all, by `BuildError::UnfitName` (#124)
- refuse two pieces of raw SQL that make the mark of a parameter together, by `BuildError::ParameterMark` (#124)
- keep a value or an expression apart from the raw SQL beside it, so `sql!({1} "0")` is `$1 0` and not `$10` (#124)
- keep the numbers of `lag`, `lead`, `nth_value`, and `ntile` within the 2147483647 that PostgreSQL takes (#124)

Three names are refused now, each of which a query could hold before:

- A name with a character beyond U+FFFF, such as an emoji. MySQL put a `?` in its place, so a column made under such a
  name is reached under the name with the `?`. MariaDB refused it.
- On MariaDB a name that begins with `#mysql50#`. It opened the table `users` by the name `#mysql50#users`, so write
  `users`.
- On both the alias of a selected column that begins with a blank or a control character. They cut it off, so write the
  alias without it.

No server took one of these names as it was written, so to refuse them is a fix and no breaking change.

Two pieces of raw SQL are refused now where they make a mark together, as one piece that holds the mark was before. On
SQLite this counts the `:3` of `'12:` and `30'` too, though it stands in a literal. Bind such a literal as a value.

## 0.2.0

### Breaking changes

- take the types of rattlebell__serialize 0.2.0

Calls, types, and derives stay as they are. A project raises the other packages of `rattlevel` it names to `^0.2.0`
along with this one, and likewise a package of `fundamentals` or `io` that went to 0.2.0, such as
`rattlebell__serialize`. Your own `Source` or `Sink`, and your own `Deserialize` that gives `alone`, changes as the
changelog of `rattlebell__serialize` 0.2.0 says.

## 0.1.2

No change that a user of `rattlebell__rattlevel_query` notices.

## 0.1.0

### Features

- add the package rattlebell__rattlevel_query (#5)
- add the schema builder (#13)
- tell what the runner of a statement asks, and drop everything in a schema (#26)
- write a struct as a row, read an assignment, and hold a ULID (#56)
- compare a text of a column by its bytes (#58)
- read the bytes of a text, and lock rows for a change that leaves their keys alone (#62)
- make uuids and ulids from random bytes, and search for any text by its words (#64)
- read and write a date, a time, and a decimal as JSON (#77)
- take the day of a time, by `Date::of` (#87)
- ask a match over an error, a `Value`, or a `Feature` for an arm for the rest, so that a new one breaks no caller (#90)
