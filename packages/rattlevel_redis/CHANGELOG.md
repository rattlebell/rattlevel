# Changelog

What changed for a user of `rattlebell__rattlevel_redis` in each release, the newest first.

## 0.2.0

### Breaking changes

- take the types of rattlebell__redis_async 0.2.0

Calls, types, and derives stay as they are. A project raises the other packages of `rattlevel` it names to `^0.2.0`
along with this one, and likewise a package of `fundamentals` or `io` that went to 0.2.0, such as
`rattlebell__redis_async`. A project that pins an older compiler pins `rattle-foundation@0.1.0-preview.4` in its place,
since bell installs this version with that one alone.

## 0.1.0

### Features

- add the package rattlebell__rattlevel_redis (#50)
- add a store for the queue, with its chains and batches, and a relay between processes (#68)
- let an application leave its section out, by `Option<RedisConfig>` (#82)
- open the cache, the locks, the sessions, the lasting connection, and the relay by a factory each (#87)
- ask a match over a fault for an arm for the rest, so that a new one breaks no caller (#90)
