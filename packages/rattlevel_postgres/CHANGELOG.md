# Changelog

What changed for a user of `rattlebell__rattlevel_postgres` in each release, the newest first.

## 0.2.0

### Breaking changes

- take the types of rattlebell__postgres_async 0.2.0

In the URL of a server, such as `DATABASE_URL`, write a port from 1 to 65535 and each number as digits alone, since the
port 0 and a number with a plus sign, such as `?port=+5432`, are refused now. A project raises the other packages of
`rattlevel` it names to `^0.2.0` along with this one, and likewise a package of `fundamentals` or `io` that went to
0.2.0, such as `rattlebell__postgres_async`. A project that pins an older compiler pins
`rattle-foundation@0.1.0-preview.4` in its place, since bell installs this version with that one alone.

## 0.1.0

### Features

- add the package rattlebell__rattlevel_postgres (#49)
- take the connector from rattlevel_app (#82)
