# Changelog

What changed for a user of `rattlebell__rattlevel_auth` in each release, the newest first.

## 0.2.1

### Features

- prove the next page, the remember series, sessions, and encryption (#125)

### Fixes

- let the actions of `Auth` that a handler runs at once wait for each other, so that none undoes a sign out (#125)
- give a 401 and no cookie by `Auth::remember` where the session ends meanwhile (#125)
- leave a session whose sign in is good no more as it is, also where a request signs in several users in turn (#125)
- drop what waits for the next page, in place of a 500, where two requests together fill a session (#125)
- run the function of `Session::update` again where another value took the room of the one it made (#125)
- end a `Session::update` whose function changes the value each time by the new `SessionFault::Unsettled` (#125)
- take a lifetime above 584 years as it is (#125)

## 0.2.0

### Breaking changes

- take the types of rattlebell__cookie and rattlebell__serialize at 0.2.0

Calls, types, and derives stay as they are. A project raises the other packages of `rattlevel` it names to `^0.2.0`
along with this one, and likewise a package of `fundamentals` or `io` that went to 0.2.0, such as `rattlebell__cookie`
or `rattlebell__serialize`. Your own `Source` or `Sink`, and your own `Deserialize` that gives `alone`, changes as the
changelog of `rattlebell__serialize` 0.2.0 says.

## 0.1.2

### Features

- choose the cookie policy by the environment (#117)

## 0.1.0

### Features

- add the package rattlebell__rattlevel_auth (#19)
- name the pages that the csrf protection trusts by one list (#40)
- add authentication and authorization (#41)
- carry flash data and the errors of a form across a redirect (#46)
- let a route ask at the start for the csrf protection before it (#57)
- reset a password from a job, put a refused sign in beside a field, and make a key by a command (#87)
- give the hash of `Credentials` as the text of its column (#87)
- give the one form of a name that somebody signs in by, which its column holds, by `sign_in_name` (#87)
- give `Record`, which a store of sessions and tokens keeps, public fields in place of functions (#90)
- bound the records in memory by `MemoryRecords::bounded`, and name the users of an owner by `Owner::users` (#90)
- give a `UrlSignerFault` where `AppKeys::url_signer` makes no signer (#90)
- ask a match over a fault for an arm for the rest, so that a new one breaks no caller (#90)
