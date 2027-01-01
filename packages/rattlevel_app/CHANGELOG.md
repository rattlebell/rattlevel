# Changelog

What changed for a user of `rattlebell__rattlevel_app` in each release, the newest first.

## 0.2.1

### Features

- prove how many attempts pass and how long to wait (#148)

### Fixes

- tell of no more attempts left than a rate limit has, also where the application put its counter below zero (#148)
- refuse every attempt at a limit of zero, also where the application put its counter below zero (#148)

## 0.2.0

### Breaking changes

- take the types of rattlebell__serialize 0.2.0

Calls, types, and derives stay as they are. A project raises the other packages of `rattlevel` it names to `^0.2.0`
along with this one, and likewise a package of `fundamentals` or `io` that went to 0.2.0, such as
`rattlebell__serialize`. Your own `Source` or `Sink`, and your own `Deserialize` that gives `alone`, changes as the
changelog of `rattlebell__serialize` 0.2.0 says.

## 0.1.2

### Features

- run the commands of a program without a server (#105)
- list the routes and clear the cache by a command (#106)

## 0.1.0

### Features

- add the package rattlebell__rattlevel_app (#4)
- take a secret as a field of an input (#20)
- tell in which environment an application runs (#17)
- add the cache, locks, and work that goes on after the response (#14)
- add the rate limit (#22)
- add events and their listeners (#24)
- add the console (#29)
- add a deadline for several futures, and the lottery (#31)
- let a section written by hand tell every fault at once (#30)
- read variables by their prefix, log an error of the program, and begin a new line after one that broke off (#34)
- tell all that has no end of its own that the application stops (#42)
- add a relay between processes, and say when another try makes sense (#44)
- let a service write spans (#36)
- write of an error of a client its status alone, whichever part of an application logs it (#43)
- add pauses that grow between tries, run work under a lock, and let a call bring a value and a log of its own (#55)
- declare the sockets without beasync, read the address, run a command alone, and replace a service in a test (#78)
- tell how much waits in a relay in memory at most, by `MemoryRelay::MAX_BYTES` and `MemoryRelay::MAX_TEXTS` (#68)
- let the verified build accept a program that serves in a task, or starts an application in a command (#81)
- refuse an empty word for an `Option` of a command, which counted as left out (#82)
- let a section written by hand tell whether one of its variables is set, by `FieldReader::is_any_set` (#82)
- take the cache, the locks, and the rate limiter from a factory each, by `in_memory` and `RateLimiter::over` (#87)
- read the log of an application in a test, by a `LogRecorder` (#87)
- give `Held`, which a store of the cache answers with, public fields in place of functions (#90)
- ask a match over a fault or an `Environment` for an arm for the rest, so that a new one breaks no caller (#90)
