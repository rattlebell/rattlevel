# Changelog

What changed for a user of `rattlebell__rattlevel_database` in each release, the newest first.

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
