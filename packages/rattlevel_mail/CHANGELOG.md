# Changelog

What changed for a user of `rattlebell__rattlevel_mail` in each release, the newest first.

## 0.2.0

### Breaking changes

- take the types of rattlebell__http_client_async and rattlebell__serialize at 0.2.0

Calls, types, and derives stay as they are. A project raises the other packages of `rattlevel` it names to `^0.2.0`
along with this one, and likewise a package of `fundamentals` or `io` that went to 0.2.0, such as
`rattlebell__http_client_async` or `rattlebell__serialize`. Your own `Source` or `Sink`, and your own `Deserialize` that
gives `alone`, changes as the changelog of `rattlebell__serialize` 0.2.0 says. A project that pins an older compiler
pins `rattle-foundation@0.1.0-preview.4` in its place, since bell installs this version with that one alone.

## 0.1.0

### Features

- add the package rattlebell__rattlevel_mail (#28)
- send a mail through the queue (#69)
- ask a match over an error or a fault for an arm for the rest, so that a new one breaks no caller (#90)
