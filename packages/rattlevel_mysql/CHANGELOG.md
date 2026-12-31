# Changelog

What changed for a user of `rattlebell__rattlevel_mysql` in each release, the newest first.

## 0.2.0

### Breaking changes

- take the types of rattlebell__mysql_async 0.2.0

Calls, types, and derives stay as they are. A project raises the other packages of `rattlevel` it names to `^0.2.0`
along with this one, and likewise a package of `fundamentals` or `io` that went to 0.2.0, such as
`rattlebell__mysql_async` or `rattlebell__serialize`. A project that pins an older compiler pins
`rattle-foundation@0.1.0-preview.4` in its place, since bell installs this version with that one alone.

## 0.1.0

### Features

- add the package rattlebell__rattlevel_mysql (#74)
- declare the connector in a program without beasync (#82)
