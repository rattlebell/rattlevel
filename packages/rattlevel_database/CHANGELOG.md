# Changelog

What changed for a user of `rattlebell__rattlevel_database` in each release, the newest first.

## 0.3.0

### Breaking changes

- refuse a default of `PerPage::up_to` that is not from 1 to its max, by `DatabaseError::UnfitPageSize` (#162)

`PerPage::up_to` gives a `Result`: put a `?` behind it in a handler, or hold the size in a constant, as "Lists of pages"
in the README shows.

## 0.2.1

### Features

- prove the plan of the migrations and the scopes of a query (#150)
- prove what a session decides and what a statement tells of its transactions (#131)

### Fixes

- refuse a run of migrations that finds no number left for its batch, by `MigrationFault::NoBatchLeft` (#150)
- let a loop join a condition over related rows as often as it likes, where a long one overflowed the stack (#150)
- give `BuildError::TooDeep` for such a condition that nests deeper than 256 levels, in place of the overflow (#150)
- run the work of `after_commit` whenever the server has committed, also where the call was dropped meanwhile (#131)
- let `retry_transaction` judge a transaction by its own failure alone, also beside others in a test (#131)
- give no `InnerTransactionOpen` for a `roll_back` where another transaction of a test begins meanwhile (#131)
- give `DatabaseError::Ended` for a transaction that begins while its test ends (#131)
- read a step of a transaction as the server does, also one with a comment right behind its first word (#131)
- let `TransactionWatch::succeed` of a driver follow every statement of a call (#131)

## 0.2.0

### Breaking changes

- take the types of rattlebell__serialize 0.2.0

Calls, types, and derives stay as they are. A project raises the other packages of `rattlevel` it names to `^0.2.0`
along with this one, and likewise a package of `fundamentals` or `io` that went to 0.2.0, such as
`rattlebell__serialize`. Your own `Source` or `Sink`, and your own `Deserialize` that gives `alone`, changes as the
changelog of `rattlebell__serialize` 0.2.0 says.

## 0.1.2

No change that a user of `rattlebell__rattlevel_database` notices.

## 0.1.0

### Features

- add the package rattlebell__rattlevel_database (#47)
- add migrations, seeders, the lists of pages, and the rules unique and exists (#48)
- tell the connection a `Database` is on (#58)
- add models: structs that are rows of a table, with typed columns, scopes, soft deletes, and encrypted values (#59)
- let a driver ask its server whether a transaction is gone, and end a stream that was left (#54)
- add the relationships of models, loaded ahead for many rows at once, and a child within its parent from a path (#63)
- give the driver of a server its variables, the first word of a statement, and what follows a transaction (#66)
- add the events of models, and factories that make rows of them (#71)
- add the search of models by a text, over the database itself or over an index that it keeps in step (#75)
- add the commands of the migrations and seeders, keep the fault behind an `Error`, and tell a value that is taken (#87)
- make a model the users of a sign in by `users!` (#87)
- tell whether another try makes sense, by `DatabaseError::retry` and by the `Retry` behind the `Error` of a `?` (#90)
- name the columns of the times of a model written by hand by functions of `Stamps` (#90)
- ask a match over an error or an event of a model for an arm for the rest, so that a new one breaks no caller (#90)
