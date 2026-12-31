# Changelog

What changed for a user of `rattlebell__rattlevel_queue` in each release, the newest first.

## 0.2.0

### Breaking changes

- take the types of rattlebell__serialize 0.2.0

Calls, types, and derives stay as they are. A project raises the other packages of `rattlevel` it names to `^0.2.0`
along with this one, and likewise a package of `fundamentals` or `io` that went to 0.2.0, such as
`rattlebell__serialize`. Your own `Source` or `Sink`, and your own `Deserialize` that gives `alone`, changes as the
changelog of `rattlebell__serialize` 0.2.0 says.

## 0.1.2

No change that a user of `rattlebell__rattlevel_queue` notices.

## 0.1.0

### Features

- add the package rattlebell__rattlevel_queue (#60)
- call functions and dispatch jobs at set times, by a schedule (#61)
- wait no shorter than the pause of the job where a service names a shorter one, and show no payload in a `Debug` (#65)
- let jobs follow each other as a chain, count them together as a batch, and put middleware around their handlers (#67)
- end jobs side by side without a deadlock on MariaDB 10.11, and prune batches again where a deadlock ended that (#73)
- run workflows, whose finished steps are kept, and which wait, get signals, and are undone (#72)
- on MySQL and MariaDB, claim, cancel, run again, and clear jobs without a wait for those of other transactions (#72)
- share the limit of one claim with a store of your own, by `claim_limit` (#90)
- tell every wrong name of a workflow at the start, by the `Err` of `Runs::open` (#90)
- ask a match over a fault or an `Outcome` for an arm for the rest, so that a new one breaks no caller (#90)
