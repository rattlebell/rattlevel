# Changelog

What changed for a user of `rattlebell__rattlevel_query` in each release, the newest first.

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
