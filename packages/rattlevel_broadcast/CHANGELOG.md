# Changelog

What changed for a user of `rattlebell__rattlevel_broadcast` in each release, the newest first.

## 0.2.1

### Features

- prove who may hear a channel (#149)

### Fixes

- show a page that joins a presence channel each user as the first connection of the user names them (#149)
- give a page that joins a presence channel the members in the order of their ids, its own among them (#149)

## 0.2.0

### Breaking changes

- take the types of rattlebell__http_client_async, rattlebell__serialize, and rattlebell__websocket_async at 0.2.0

Calls, types, and derives stay as they are. A project raises the other packages of `rattlevel` it names to `^0.2.0`
along with this one, and likewise a package of `fundamentals` or `io` that went to 0.2.0, such as
`rattlebell__http_client_async` or `rattlebell__serialize`. Your own `Source` or `Sink`, and your own `Deserialize` that
gives `alone`, changes as the changelog of `rattlebell__serialize` 0.2.0 says.

## 0.1.1

No change that a user of `rattlebell__rattlevel_broadcast` notices.

## 0.1.0

### Features

- add the package rattlebell__rattlevel_broadcast (#51)
- take the relay from the services (#76)
- take the broadcaster over the sockets of the application from a factory, by `Broadcaster::over` (#87)
- ask a match over a fault or a frame of the server for an arm for the rest, so that a new one breaks no caller (#90)
