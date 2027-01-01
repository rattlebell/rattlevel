# Changelog

What changed for a user of `rattlebell__rattlevel_view` in each release, the newest first.

## 0.2.1

### Fixes

- follow a redirect whose location holds a blank or a character beyond ASCII (#147)
- take a relative location such as `12:30` for a path (#147)
- keep the flash data over a redirect to an address that `Redirect` does not take (#147)
- keep two links of a head apart that had one key, by an escape of `:` and `%` in their `data-inertia` (#147)

## 0.2.0

### Breaking changes

- take the types of rattlebell__http_client_async and rattlebell__serialize at 0.2.0

Calls, types, and derives stay as they are. A project raises the other packages of `rattlevel` it names to `^0.2.0`
along with this one, and likewise a package of `fundamentals` or `io` that went to 0.2.0, such as
`rattlebell__http_client_async` or `rattlebell__serialize`. Your own `Source` or `Sink`, and your own `Deserialize` that
gives `alone`, changes as the changelog of `rattlebell__serialize` 0.2.0 says.

### Fixes

- keep the work of a partial reload in line with the size of its props (#128)

## 0.1.2

No change that a user of `rattlebell__rattlevel_view` notices.

## 0.1.1

No change that a user of `rattlebell__rattlevel_view` notices.

## 0.1.0

### Features

- add the package rattlebell__rattlevel_view (#43)
- serve the build of Vite, and lead a visit of Inertia to a page of HTML (#87)
- ask a match over a fault for an arm for the rest, so that a new one breaks no caller (#90)
