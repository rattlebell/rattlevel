# Changelog

What changed for a user of `rattlebell__rattlevel` in each release, the newest first.

## 0.2.1

### Fixes

- tell a new project where it runs, and guide by the released bell (#123)
- take the fixes of the packages below this one at 0.2.1, which their changelogs name

A new project now tells its `Application` the environment it runs in, so `cache:clear` asks for a confirmation in
production alone. A project made before does the same once its `src/main.rt` calls `.environment(config.environment)` on
the `Application`.

## 0.2.0

### Breaking changes

- take the types of rattlebell__serialize and of the packages below this one at 0.2.0

Calls, types, and derives stay as they are. A project raises `rattlebell__rattlevel_view` and the package of its driver,
such as `rattlebell__rattlevel_sqlite`, to `^0.2.0` along with this one, and likewise a package of `fundamentals` or
`io` that it names and that went to 0.2.0, such as `rattlebell__serialize`. Your own `Source` or `Sink`, and your own
`Deserialize` that gives `alone`, changes as the changelog of `rattlebell__serialize` 0.2.0 says.

### Fixes

- read a path whose one parameter is an empty text as `None` where the type is an `Option`

## 0.1.2

### Features

- make a project in React or in Vue, and with Tailwind (#119)
- write the parts of an application by make (#116)
- write a new project with rattlevel new (#113)
- bring the program rattlevel (#108)

## 0.1.1

No change that a user of `rattlebell__rattlevel` notices.

## 0.1.0

### Features

- add the package rattlebell__rattlevel (#80)
- give on `HeaderFault`, `UrlSignerFault`, and `claim_limit`, and no name that a macro alone calls (#90)
