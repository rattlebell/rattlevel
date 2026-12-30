# Contributing

This repository takes its rules, its scripts, and its workflows from
[`rattlebell/io`](https://github.com/rattlebell/io), whose packages do IO as those here do. What differs is marked
**Differs**, with the reason. The rules exist so that every package can take its proofs, one function after another,
without a change of shape. `docs/GUIDE.md` of the Rattle repository and the README of its Rust dialect
(`tests/dialect/README.md`) explain the terms.

The scripts are copies, since bell publishes packages of Rattle alone and `rattlebell/io` offers its scripts to no other
repository. Mend a fault of one there too.

**Differs:** `scripts/run-program.sh`, `scripts/check-refused.mjs`, `scripts/check-databases.sh`,
`scripts/check-redis.sh`, `scripts/servers.sh`, `scripts/check-modules.mjs`, `scripts/check-given-on.mjs`,
`scripts/check-readme-code.mjs`, `scripts/check-growing-enums.mjs`, `scripts/check-proofs.mjs`,
`scripts/list-packages-to-prove.mjs`, `scripts/lay-out-package.mjs`, `scripts/root-check.mjs`,
`scripts/check-new-projects.mjs`, `scripts/make-database-projects.mjs`, `scripts/new-projects.mjs`,
`scripts/new-frontends.mjs`, `scripts/check-tour.mjs`, `scripts/write-starters.mjs`, `scripts/programs.mjs`,
`scripts/check-make.mjs`, and the tests beside them have no counterpart there: only here does a package promise what
does not compile, write text that a database reads, hold the stores on a server to the promises of those in memory, have
so many modules that their order needs a check, let its enums get cases, take contracts from several pull requests at
once, give on what others hold, with a README that builds a whole application, prove what it publishes before its
release, and write a new project and the parts of an application.

**Differs:** a release tag takes the verdict of the run of CI on `main` for its commit, which
`scripts/has-passed-on-main.mjs` finds for `.github/workflows/publish.yml`. A release here gives many packages their
tags on one commit, and the whole CI, which each tag runs there, takes about an hour.

## The rules of a package

1. **A plain Rattle root, the code in dialect modules.** `src/lib.rt` is plain Rattle and holds only the crate doc,
   `mod` lines, `pub use` lines, and `#![total]` once every function of the package is proven total. Every other module
   starts with `#![dialect(Rust)]`, also one whose functions state contracts. The dialect keeps overflow, index, and
   cast checked at run time, which leaves no proof goal in a function that is not total.

   A function is partial until it is proven total, which `#[total]` before it says: it always ends and never panics.
   `#![total]` in the root takes the place of these marks, and only once it can stand for every function. One that does
   IO cannot be total, so a package with IO keeps the marks. The package README says in one line which of its public
   functions are partial.

   A function that does IO, or calls one that does, is marked `#[unconfined]`, and no other is. The plain root keeps the
   rest of the crate confined, so the compiler itself holds a module without the mark to no IO. Every function of
   `beasync` counts as IO, a clone of a `Handle` too.
2. **What needs no IO stands in modules of its own.** A match, a limit, or the decision of a middleware takes values and
   gives values, and touches no socket, no clock, and no kernel. The part that does IO reads, asks them, and writes.

   **Differs:** such a module is not public for the sake of a test. A framework is what other code is built on, so what
   a package shows, it has to keep. It shows what an application needs, and its tests go through that.
3. **Lawful traits on every public type that is a value.** In the dialect, the names `PartialEq`, `Eq`, `PartialOrd`,
   `Ord`, and `Hash` stand for the loose traits, which meet no lawful bound. `std::lang::rust::native` holds the lawful
   traits of the same names: import them from there, so that a derive gives the lawful ones, and write no impl of them
   by hand, since a handwritten lawful impl owes a proof. No loose collection (the dialect's `HashMap`, `BTreeMap`,
   sets, heap) is part of a public type. A type derives fewer of them only where the compiler takes no lawful derive, or
   where the derived impl would be wrong for the type, such as the comparison and the hash of a type that holds a
   secret; the package README names which and why. A type that holds a secret derives no `Debug` either.

   **Differs:** it may have a `Debug` written by hand that shows nothing of the secret, so that a struct which holds it
   among other settings can still derive its own. The macro `impl_debug!` of `rattlevel_http` writes the one that shows
   some fields of a struct and hides every other.

   A type that holds a socket, a task, a body, or a closure is no value, so it derives none of them.
4. **Bad input is an `Err`** of an error type of the package, never a panic: an enum, or a struct where every fault has
   the same fields, with a kind once it has more than one fault. Whatever comes from outside, a peer or a file, is
   bounded in work, nesting, and memory.

   **Differs:** this holds for each function a request reaches, whatever its argument, because a panic in Rattle ends
   the process with every other request in it, and nothing can catch it. So no such function calls `unwrap` or `expect`,
   indexes without a check, or adds what a peer sent without a checked add. The README of a package that calls code of
   an application tells the application the same.
5. **Dependencies.** A package may depend on published packages of the scope `rattlebell` and on
   [`beasync`](https://github.com/beantwist777/rattle-beasync), the async runtime, and on nothing else. A package of
   another repository is taken from the registry by its version, such as `"rattlebell__json": "^0.1.0"`; a sibling of
   this repository by path and by version, such as `{ "path": "../rattlevel_http", "version": "^0.1.0" }`, since a
   publish needs the version. `beasync` belongs to another owner, so it is pinned to the exact version `0.1.0`: read
   what a newer one changes before you raise it, here and in `scripts/check.sh`, which holds this rule.

   **Differs:** a core package depends neither on a driver nor on a package that an application adds. "The packages" in
   the README names both kinds, with the reason.
6. **No `unsafe`.** **Differs:** `rattlebell/io` admits a small block where `std` leaves no other way to the operating
   system. Here `http_async`, `secure_random`, and `beasync` stand between a package and the system, so that reason
   does not hold.
7. **Tests live in `tests/src/<name>.rt`**, outside the package folder, since a pack takes every allowed file below it.
   The module names no dialect: a submodule of `tests/src/main.rt` is in the Rust dialect with it, unless it names
   another, as `lawful.rt` does. Its `pub fn run()` checks known answers from the RFC or the standard of the format, and
   calls `holds_laws` of `tests/src/lawful.rt` with each public type that derives every lawful trait, so the build
   refuses a type that is only loose. A type that derives fewer of them under rule 3, or has only one value, takes the
   helper of each trait it derives instead.

   A test may open sockets, on the loopback interface alone, on a port the system picks. It waits for what it expects
   and not for a time, and where a deadline is the thing tested, it sets a short one.

   **Differs:** what a driver or a store does on a server is tested on one. `scripts/check-databases.sh` and
   `scripts/check-redis.sh` start the test program with an argument for each server, so `run` holds only the tests that
   need none.

   **Differs:** a package here has more parts than one of `rattlebell/io`, so its `run` calls one submodule per part,
   `tests/src/<name>/<part>.rt`. Where the tests of a package are too much for one proof, as the doc of
   `tests/src/main.rt` says, a part of them is a module of its own that `main` runs too,
   `tests/src/<part>_of_<name>.rt`. And what a package promises not to compile, such as a
   comparison of a column with a value of a wrong type, stands in a program in `tests/refused/<name>/`, where the
   comment `//~ <text>` on a line says which error the compiler gives there. `scripts/check-refused.mjs` holds each
   program to exactly these errors.

   **Differs:** `scripts/check-processes.mjs`, which `scripts/check.sh` runs on x86-64 Linux, starts programs as
   processes, sends them signals, answers them on a terminal, and judges their end, since `std` can do none of the
   first three. It starts the example `hello`, the program `rattlevel`, and the test program with an argument, which is
   then one application of the `processes.rt` in the tests of a package. `scripts/drive-pusher.mjs` visits that of
   `rattlevel_broadcast` with the published clients of its protocol, which `package.json` pins. With other arguments the
   test program is one of two processes that migrate the same file of SQLite, or work on the jobs in it, at once.
   `scripts/check-new-projects.mjs` holds what `rattlevel new` writes in the same way: it builds a project of each
   choice with its frontend, runs its test, and asks its first page. Of a project with a frontend it asks each file of
   that page too, and with React and Vue the form.
8. **`proofs/Lib.antt` in every package.** Safe code that calls the kernel or awaits a future leaves goals, also where
   no function states a contract, so each package carries this file, which has the default tactic of Rattle try them. It
   is a copy of `proofs/Lib.antt` at the root until the package gets specs, lemmas, or proofs of its own, as "Contracts
   and proofs" below says. bell takes it for the package alone, and not for a program in it, which gets a copy of its
   own once its proof leaves a goal: none does yet.

   No manifest has a `proof` key, also not that of a package with contracts. The key is only the word of the publisher,
   which the registry does not verify, while the platform checks each version itself, as "Using a version early" in the
   README says. What a package proves stands in its README.
9. **No `minimumReleaseAgeExclude` in the manifest of a package.** bell reads it only in the root project of an install,
   so in a package it does nothing. The README shows the line a project of a user adds.

   The packages here depend on published versions, so the private programs of this repository, `tests` and those under
   `examples`, name `rattlebell__*` there, and `beasync` alone beside it while the pinned version is younger than 72
   hours.
10. **The modules of a package have an order.** Each uses only modules that do not use it, by themselves or through
    others, so that one can be read, tested, and changed without what is built on it. A module may use the one that
    lists it, such as `extract::path` the trait of `extract`. The compiler takes a circle of modules without a word, so
    `scripts/check-modules.mjs`, which `scripts/check.sh` runs, refuses it. It reads the paths, so each starts with
    `crate::` and the name of a module, never with `super::`, nor with a type that `src/lib.rt` gives on. A macro with
    `#[macro_export]` stands at the root of its crate, so its path is `crate::` and its name, and counts as a use of
    the module that declares it. Only a parent that gives a name on from a child it lists may write the child alone, as
    `pub use path::Path;` in `extract` does. A child names through its parent only an item that the parent declares
    itself, and every other thing by the path of the module that holds it.

    A program of a package, below `bins/`, has an order of its own, which the script holds in the same way. Its root is
    `main.rt`, which is in the Rust dialect as its other modules are.

    **Differs:** the packages here have some thirty modules each, where those of `rattlebell/io` have a few.

Every public item has a doc comment.

## The rules of the framework

These have no counterpart in `rattlebell/io`, whose packages stand alone. Here one package builds on the other.

1. **No ambient state.** No package holds a global, a thread-local, or a value set for the time of a task. What a
   function needs is an argument, and what a handler needs is an argument it takes from the request. A signature then
   shows what code needs, a test gives it without a reset between two tests, and a task that `spawn` starts loses
   nothing, since `beasync` hands no such value on. The model reads its configuration, its context, and its log from
   globals; an application here names them.
2. **Nothing is found by itself.** Rattle has neither procedural macros nor build scripts, and a macro cannot see the
   module beside it. So an application lists its routes, its services, and its jobs in one place, and what is missing
   there is an error when it starts, never at a request.
3. **A package adds beside what stands.** What a later package brings to a request, such as a session or a user, a
   handler takes the same way as a path parameter, and a middleware puts it there. `rattlevel_http` holds the parts for
   it: a `Middleware` puts the value into the extensions of the request, a `TypeMap`, which holds one value of each
   type, and an extractor, a type with the trait `Extract`, takes it out for the handler. The response has such
   extensions too, for what goes the other way. A public struct has private fields and a function for each, so a new
   field breaks no caller.

   The records between a package and the stores that others write for it are the exception, such as `NewJob` and
   `ClaimedJob` of `rattlevel_queue`: they have public fields and no function. A store has to keep every field, and one
   that passed over a new one would lose it without a word. So there a new field has to break the build.

   An enum that a caller reads and that can get a case, such as every fault and `FileKind` of `rattlevel_http`, carries
   `#[non_exhaustive]`, so that a new case breaks no caller. One that a store, a driver, or a transport has to handle
   whole carries none, such as `StepState` of `rattlevel_queue`: there a new case has to break the build, as a new field
   of a record does. Nor does one that a caller only writes, one that is complete by its nature, or one that no caller
   reaches. `scripts/check-growing-enums.mjs`, which `scripts/check.sh` runs, holds this, and its list `closedEnums`
   names each enum without the attribute under the reason it is closed for.
4. **Every fault the start can see is told at the start, and all at once**, so that nobody mends one to find the next.
   The type for all of them is `Faults` of `rattlevel_http`, over the fault type of the package. A fault type that a
   public function gives as its `Err` goes through the macro `impl_fault!` beside it, which makes it a
   `std::error::Error` whose `Debug` shows its `Display`, so that a `main` takes it by `?` and prints it readably.
   `impl_display!` writes that `Display` from one text for each variant of an enum, or one for a struct.

   A fault that has to stay readable behind the `Error` of `rattlevel_http` is the exception, such as `DatabaseError` of
   `rattlevel_database`: it has no `Display`, but a function `log_text` and a `From` of its own, which puts the fault
   among the extensions of the `Error`. With a `Display`, the `?` of a handler would keep its text alone.
5. **No detail of an internal error reaches a client**, and no value a client sent reaches the log, since it may be
   personal. An error keeps the two texts apart. `impl_text_form!` writes the `Serialize` and the `Deserialize` of a
   value that goes as its text. Its error is the text of the fault that `FromStr` gives, so that fault names nothing of
   what was read.
6. **`rattlevel` gives on every public name of the core packages.** An application lists that package alone, so a name
   it lacks is out of reach. A new one goes into the module of its task there. A macro is called in `examples/tour` too,
   which lists `rattlevel`, one driver, and the packages that the README adds, such as `rattlevel_view` and
   `rattlevel_mail`, and never another core package, so what a macro of the core writes still reaches everything through
   its own crate. And a Rust or an HTML block of the README of `rattlevel` stands word for word in `examples/tour`, so
   change both. A Rust block that shows a file as `rattlevel new` writes it stands in the starters, and one that a later
   section replaces in `tests/src/rattlevel.rt`. `scripts/check-given-on.mjs` and `scripts/check-readme-code.mjs`, which
   `scripts/check.sh` runs, hold this.

   The README goes on from a new project, so the tour is the project that `rattlevel new` writes, with what the README
   adds. `scripts/check-tour.mjs`, which `scripts/check.sh` runs on x86-64 Linux, holds it to that, and writes the files
   that the README leaves alone with `--write`. It takes the path of the program, which `bell run rattlevel help` in
   `examples/tour` builds to
   `examples/tour/.rattlebell/build/dependency-programs/rattlebell__rattlevel/rattlevel`. Where a starter changes a file
   that the README adds to, the tour and the block follow by hand, and where the manifest of a new project changes, that
   of the tour does.
7. **What `make` writes compiles as it stands.** The command `make` of the program `rattlevel` has a text for each part
   of an application, in `packages/rattlevel/bins/rattlevel/src/make/kinds/`. `scripts/check-make.mjs`, which
   `scripts/check.sh` runs, makes one part of each kind in a copy of `examples/tour` and puts in the lines that the
   command prints. The copy then has to build and to pass its test, with `tests/made/made_checks.rt` beside it. So a
   change of the framework that breaks a form fails there: change the text of the kind with it. The script finds the
   places of the lines by texts of the tour, and names the text that is gone or there twice.

## Contracts and proofs

A package may state contracts, and `bell check` then proves them. The rules are those of
[`rattlebell/fundamentals`](https://github.com/rattlebell/fundamentals), whose packages `url`, `json`, and `postgres`
show what a whole package looks like. "The smallest example" below is the one to start from here. Each part has its
place, for the module `src/array.rt` of a package:

- `src/array.rt`: the contract of a function stands between its signature and its body, as `requires` and `ensures`. The
  contract of a public function is part of the public surface of the package, and so are the specs it names.
- `specs/Array.antt`: the words the contracts of the module are written in, `specs.array.<name>` in a contract. A spec
  stands apart from the code: it follows the RFC, the standard, or the documentation of what reads the result, such as
  a database, and names no function and no constant of the package, since it would change along with a fault there. What
  only the contract of a private function writes stands under a comment that says so, since it may change with that
  function.
- `lemmas/`: `Laws.antt` holds what follows from the specs, for the proofs of other packages to import. Any other file
  there serves the proofs of the package alone, and a comment in `specs/Lemmas.antt`, which lists them all, says so.
- `proofs/Array.antt`: the loop invariants of the module, the answers to the goals that the default tactic leaves open,
  and a tactic for its goals alone, such as `pub ruleset array-default_tactic = (auto, append-nil)`. No other package
  names these files, so they may change freely.

A module below a folder, such as `src/value/parameter.rt`, has the files `ValueParameter.antt` and writes
`specs.value_parameter.<name>`, and its tactic is `value-parameter-default_tactic`.

**Several pull requests add contracts to one package without a conflict**, since each works in the files of its module.
What they share is `Lib.antt` of `specs/` and of `proofs/`, and each of the two is a list: beside its head and comments
it holds exports alone, each whole in one line. A module adds two lines to `specs/Lib.antt`:

```
pub mod Array
pub use Rattle.rattlebell__rattlevel_postgres.specs.Array as array
```

And it adds two to `proofs/Lib.antt`, which also names the one default tactic, without which no contract is proven:

```
pub mod Array
pub from Array use *
```

Where two branches add such lines in one place, git takes both in a rebase, because `.gitattributes` gives these files
the merge driver `union`. It would do so with any other line too and say nothing, so `scripts/check-proofs.mjs` holds
each file with that driver to be such a list. A further one, such as `specs/Lemmas.antt`, or a `lemmas/Laws.antt` that
only gives on laws of the files beside it, joins with a line in `.gitattributes`.

**A contract says what a caller needs**: what the result is, for which arguments the function fails and with which
error, and what a mutation leaves behind. One that says next to nothing is worse than none, since it reads as a promise.
Where a claim cannot be proven, state the weaker one that can. Before a function that does IO gets a contract, move what
it decides into a function without IO, as rule 2 of a package says, in a change of its own.

**The README of the package says under "What is proven" what is**, in words that a caller reads without the specs, and
names what is not.

**No proof takes an axiom.** `scripts/check-proofs.mjs` refuses one by the text within a second, and `bell check` in the
verified build, as it refuses a goal that nothing proves.

**Before a contract is merged, plant a fault** in the code or in the contract, and see that `bell check` answers
`refused`, be it for a goal left open or for a written proof that the fault breaks.

The proof of a whole package takes a quarter of an hour and more, since it proves every package below it too. To work on
one module, copy it with its specs and proofs into a small package outside the repository, under the name of its package
and with the `rattle` of `tests/rattlebell.json` in the manifest. There `bell prove` names the open goals and
`bell check` gives its verdict, each within seconds.

## The verified build

CI holds every package, the tests of each package, each program of a package, and each example to `bell check`, the
verified build of bell. "Checking it on your machine" in the README says how to run it, and the doc of
`tests/src/main.rt` what it asks of the test program.

It proves a program as one, in a number of steps that nothing raises and in memory that grows with the program, behind a
proof of every package below it. Nothing of a proof is kept for the next one.

**Differs:** the tests here are one program, and too much for the step limit and for the 13 GB that CI gives a proof. So
`scripts/check-verified-build.sh` deals the modules of tests out to shares, and CI proves each share in a job of its
own, where `rattlebell/io` has several test programs, each proved whole. A new module of tests, a new program of a
package, or a new example joins by itself. Add a share in `.github/workflows/ci.yml` once a proof ends with "stopped at
the step limit" or "crashed (signal: 9, SIGKILL)", and where the tests of one package are too much alone, split them as
rule 7 says. The log of a job names what each check took, as in `at most 9437184 KB in one process`. A number near 13 GB
is no fault, since the compiler sees that bound and starts less at a time below it. The check to wait for is
`verified-build`, which passes once every job did.

**Differs:** CI also proves a package the way rattlebell.com proves a published version, which is another proof than the
one below the test program. The header of `scripts/lay-out-package.mjs` says what the form of that proof is, and the one
of `scripts/list-packages-to-prove.mjs` which packages a run takes.

A proof writes up to 30 GB, and on a full disk it can end as if the package were at fault: the compiler names the error
"no part of module … can be written: … No space left on device" and exits as it does for a refused crate. That is how
rattlebell.com refused `rattlevel_sqlite` 0.1.0, as far as its answer tells: with enough disk the package is proved, and
with 25 GB its proof ends at the crate the platform named. The answer keeps only the name of that crate, under
`dependency-refused`. So where it names one that the platform accepted before, prove the package with
`GITHUB_REF_TYPE=tag scripts/check-verified-build.sh packages <name>`, which takes every dependency from the registry as
the platform does, and look at the disk before you look for a fault in the package.

A library that is accepted can still fail each program that uses it, since the build follows a program into every
function it can reach. So a new form counts as accepted only once a program that calls it is.

The verified build also searches the source for files and for code of another language that it does not follow, and does
not stop at a string: a literal with `mod walk;`, `extern {`, or `include!` in it counts as such a place. bell then
accepts every package of that proof "perhaps on trust", those that hold no such literal too, with the exit code 0 all
the same, so `scripts/check-verified-build.sh` fails at such an answer. Search what you changed for one, and escape a
character of the text, as in `"pub mod\x20walk;"`.

The verified build fails at forms that `bell build` takes. It calls the crate refused where Rattle names a place in it,
or what nothing proves, undecided where Rattle names neither or calls the fault a compiler bug, and uncheckable where
the proofs do not support a part of the language yet. The packages below that crate stay undecided then, which says
nothing about them. Whoever raises the pin of bell or of the compiler probes the forms again. Each one below fails with
`rattle-foundation@0.1.0-preview.4`, and in a small program, unless its entry says that a small case passes. An entry
quotes the compiler. bell gives of it the first fault of a package, and where the proofs do not support a part of the
language, only the word `language-feature`.

- **A library that names a socket future of `beasync`**, the one of `TcpStream::read`, `write`, and what calls them, and
  of `TcpListener::accept`. The log says "the MIR of" the crate "fails its type check". A program that names the same
  future is accepted. So a package that needs sockets is generic over the traits `Listener`, `Connector`, and `Socket`
  of `net_async`, and a macro writes the types into the program. The cause is a public `async fn` that hands a closure
  of its own to a private generic `async fn`, so no public `async fn` of a package here does that.
- **A library that awaits an `async fn` of another package which hands an `async` block of its own to a generic
  `async fn`**, such as the `timeout` of `beasync`: "the MIR of" the library "fails its type check with
  `--max-type-depth`". The package that has the function is accepted, and so is a program that awaits it, so only a
  library over it shows the fault. In a function of your own, hand on the future of an `async fn` in place of the block.
  Where another package has the function, as `redis_async` 0.1.0 has `Client::run` and `Subscriber::subscribe`, let a
  macro write the call into the program and keep it as a pointer to a function, as `redis_connector!` of
  `rattlevel_redis` does with these two. `Subscriber::next` hands on no block, so a library may await it itself.
- **An `async fn` in an impl whose parameter has an `Fn` bound**, such as a trait of handlers implemented for every
  function: "proofs don't support this bound on a function that is `async` yet". Write a plain `fn` that gives a
  `Pin<Box<dyn Future<Output = _> + Send>>` and boxes an `async` block.
- **`downcast` of an `Arc` or a `Box` of a `dyn Any`**: the program "calls functions of another language", of which the
  log names one of `std` that ends in `downcast`. `downcast_ref` is accepted, so read such a value by reference and
  clone what has to outlive it.
- **A method that takes `self: Arc<Self>`, called on an `Arc` of a `dyn` trait**: the same, and the log names `into_box`
  and `from_opened` of `std`. Let the method take `&self` and give a future that borrows it, as the `StoreFuture` of
  `rattlevel_app`.
- **`Any` of a type with type parameters**, such as `Vec<String>` or `Arc<Pool>`: "no proof can be generated yet for
  `Any` for a type that its `TypeId` doesn't determine in the logic". Wrap it in a struct of its own without parameters.
- **A bound that sets an associated type with a bound of its own**, such as `F: Factory<Args, Service = ()>` where
  `Service: Any`: "proofs support an `Any` bound only on a type parameter with no `DynDrop` bound, or an associated
  type". Leave the associated type without a bound, and put the bound on a type parameter that it is set to, such as
  `S: Any, F: AsyncFunction<Args, Output = Result<S>>` in `rattlevel_app`. Where the bound is a trait of ours, as in
  `P: OneTimePurpose<Users = Customers>`, the log says "the compiler can't yet check this item's statement against its
  source". A helper of the tests then takes what the type parameter would have made.
- **A value that an `async fn` lends over an `await` and moves afterwards**, such as the names of the keys of a request
  that the reader of its answer then takes: "no proof can be generated yet for sending this future", at the place that
  boxes it. Let the value end where it stands, and read what you need from the answer.
- **An `async fn` that holds a borrow from a value it has taken apart at an `await`**, such as a list of references into
  `self` after another field of `self` was moved. The function itself is accepted, and whoever spawns its future or
  awaits it in a hook, a command, or a handler gets "no proof can be generated yet for sending this future". A variable
  lives to the end of its block, so do what awaits nothing in a plain function, as `Application::prepare` of
  `rattlevel_app` does with `check`. A test that spawns the future shows the fault, as `served_by_a_task` does.
- **An `async fn` that holds a borrow of a value that is not `Sync` at an `await`**, such as a header of a reply that the
  next request asks for. `bell build` takes it, and the fault is the one above, at the place that sends the future and
  far from the one that holds the borrow. So a type that a caller may borrow from at an `await` is `Sync`, as `Exclusive`
  of `rattlevel_http` makes a `Response`, and a test asks for it, as `responses_at_an_await` does.
- **A function without `#[unconfined]` that drops a value whose `Drop` does IO**: `bell build` does not notice it. Mark
  each function such a value ends in, or hold the value behind a `Box<dyn Fn>` that a function with the mark makes, as
  `rattlevel_view` holds its `Client` of `http_client_async`. A function that passes the value on needs no mark.
- **A function without `#[unconfined]` that names such a value as the type of a call**, such as `check::<RateLimiter>()`:
  it counts as a drop too, though nothing is dropped. `TypeId::of` and `type_name` do not, so let the called function
  take what these two give, as `check_service` of `rattlevel_app` does.
- **A pointer to a generic function**, such as `read::<T>` kept in a struct: "no proof can be generated yet for a pointer
  to a function that needs `T` or its bounds to last". Bound the type by `T: 'static`. The bound does not reach the
  future of an `async fn` of a trait, as in a pointer to a function that hands `T::wait` on: "no proof can be generated
  yet for passing on a bound that may be kept for longer than its type is known to live". Let the trait give a `Boxed`
  of `rattlevel_http` there.
- **A function that makes a trait object of what does IO** and has no mark itself, be it a type with an
  `#[unconfined]` method or a closure that calls one, such as a `Box<dyn FnOnce(&mut Request)>` that asks a database:
  "the function around this uses" it, "which may do any IO". Making the object counts as its IO, though nothing is
  called, so mark the function and what calls it. The same holds for a method that gives `&mut dyn Any` of a type whose
  `Drop` does IO, such as a connection: mark it in the trait and in each impl.
- **The future of a method of `Socket` in a `Box` for a `dyn`**, as `Box::pin(Socket::read(self, buffer))`: "no proof can
  be generated yet for a `dyn` that hides a generic associated type with a lifetime". Await it in an `async` block, and
  box that: `Box::pin(async move { Socket::read(self, buffer).await })`.
- **A macro of a package that writes a function with IO, called in a library**: outside its own crate it can neither
  write the mark `#[unconfined]` nor take it from its caller. So `input!` works in a program, which needs no mark, and
  in no library. Say so in the doc of such a macro.
- **A closure for `'static` in a function that has type parameters**, such as a factory of services in a helper of the
  tests: "no proof can be generated yet for a closure or a future that outlives a borrow in its type", or "for a call
  that needs a bound between lifetimes which the function's trait doesn't have". Make the closure in a function of its
  own that has none, or write a free function in its place where it captures nothing.
- **An `async` block that captures a slice of borrowed texts**, a `&[&str]` that the function around it takes: "no proof
  can be generated yet for a call that needs a bound between lifetimes which the function's trait doesn't have". Let it
  own a `Vec<String>`, and borrow the texts inside.
- **`Arguments::check` in a `Middleware::check` where one of the extractors does IO**, such as
  `<(Service<Store>, Log)>::check(facts)`: "the function around this uses" its `extract`, "which may do any IO". Mark
  the `check` of the middleware `#[unconfined]`, or ask the extractor itself, as `<Service<Store>>::check(facts)`.
- **A generic function that hands another one a closure around its own**, such as a helper of tests over
  `with_runtime`: "compiler bug: the proof generated for" it "doesn't check". Write out what the other one does. The
  same holds for a closure with an `async` block that uses no type parameter: put it into a function without any. A
  closure that neither waits nor blocks, and only makes a value and calls its own with it, passes, as that of
  `on_bench_over` in `tests/src/driver_tests/bench.rt` does.
- **An `async fn` in an impl over a type parameter whose bound is a trait with a parameter of its own**, such as
  `impl<U: Users, P: OneTimePurpose<U>> Extract for OneTimeTokens<U, P>`: "expected type" `ByLifetimes`, "but this has
  type" a `List`. Make the parameter of the trait an associated type, as `OneTimePurpose` of `rattlevel_auth` does with
  its `Users`.
- **`Service::check` of a service whose `Clone` does IO**, since it holds a `Handle`, called in the `check` of an
  extractor: "the function around this uses" that `clone`, "which may do any IO". Mark the `check` `#[unconfined]`.
- **A function with many large proofs**: "no proof can be generated yet for a function whose proof exceeds antt's step
  or memory limit". Split it. What takes most is a type in the arguments of a handler that is generic over a trait with
  several `async` functions, since each route proves those bounds anew. So let such a type name what it gives, as
  `SignedIn<Customer>` of `rattlevel_auth` does, and not the service that finds it. A small case passes: twenty routes
  whose handlers take an `Auth<Customers>` and a `PasswordResets<Customers>` each.
- **`include_str!` of a file that is no `.rt`**, such as a template beside the module: it "needs a UTF-8 file, and
  `include_bytes!` any file, inside the folder of the crate's root", also where it stands there. Write the text into the
  module, or read the file at the start.
- **A method without IO that carries a bound whose trait has an impl with IO**, such as a `filter` of a query beside a
  bound on what the query loads: "the function around this uses" the method of that impl, "which may do any IO", though
  `filter` calls none. Put such methods into an `impl` block without the bound, as the methods of `ModelQuery` in
  `rattlevel_database` that only build stand apart from those that ask.
- **A closure handed to `transaction` inside a provided method of a trait that has a type parameter of its own**, such
  as a `create<V>`: "compiler bug: the proof generated for" the closure "doesn't check, unless it needs a larger
  `--max-type-depth`". A free generic `async fn` that hands it one fails the same way, and a method without such a
  parameter passes. Let the method call a free `async fn` that takes `begin`, and then `commit` or `roll_back`, as
  `models/model/write.rt` of `rattlevel_database` does with `end_by`, which chooses between the two.
- **An `async fn extract` in an impl over two type parameters that each name a model by an associated type**, such as
  `P: PathModel` and `C: PathModel`: the log begins "compared part by part, the two types first differ where one has
  `RattleDescriptions.Function.lasts_the_call`". Bound the parameters by the models themselves, as `P: Model` and
  `C: Model`.
- **A bound on the parameter of a trait that leads back to that trait**, such as `trait LoadKinds<K: KindName>` beside a
  `KindName` whose associated type is a `LoadKinds<Self>`: "the bounds here lead back to themselves", at each impl of the
  program, while a library that declares the two alone is accepted. Over a third trait between the two it is "a trait's
  associated types have bounds that lead back to it", at the traits themselves. Leave the parameter without a bound in
  the traits, and hand on as a parameter of its own what the bound gave, as `models/kinds.rt` of `rattlevel_database`
  does.
- **A contract on an `async fn` of a trait**: bell calls the package uncheckable, "since it uses what the proof system
  does not check: language-feature". A free `async fn` may state one, and so may a method of a trait that is not
  `async`. So state it of the function that decides what the method does.

Where the verified build takes a part in no form, leave the part out and say so in the README of the package. No rule is
loosened for it.

## The title of a pull request

The changelog of each package is written from the titles of the pull requests merged to `main` whose scope names the
package, so every title is a Conventional Commit with exactly one scope, which
`.github/workflows/pull-request-title.yml` checks: `<type>(<scope>): <summary>`, all in lower case but the summary,
with a `!` before the colon for a breaking change, such as `fix(rattlevel_http): refuse an empty host`. A pull request
is merged with a merge commit, since the changelog reads the title from the merge commit `Merge pull request #<n>`: one
merged by squash or by rebase gives no entry.

- `scripts/release/pull-request-title.mjs` names the types, and `scripts/release/changelog.mjs` the types the changelog
  takes and the group of each.
- The summary holds none of the marks `summaryMarkupMarks` in `scripts/release/pull-request-title.mjs` lists, also not
  inside backticks, since the changelog shows it as Markdown.
- The scope is the name of the package, its folder under `packages/`, when a user of that package notices the change,
  wherever its code lies. Else it is the part the change works on, such as `ci`, `release`, or `tests`.
- A change that the users of several packages notice gets a pull request of its own per package, since a title has one
  scope.

## Adding a package

A package is the parts below. `scripts/check.sh` holds those its steps name; the review of its pull request holds the
rest. Beside them, the verified build has to accept the package: see "The verified build" above.

- `packages/<name>/`, where `rattlebell__<name>` is a package name bell takes, which `scripts/check.sh` checks, with
  `rattlebell.json` (name `rattlebell__<name>`, version `0.1.0`, or that of the other core packages for one of them,
  license `Apache-2.0`, the repository, keywords), `README.md`, `src/lib.rt`, and `LICENSE` and `proofs/Lib.antt` with
  the bytes of those at the root. "Contracts and proofs" says what a package with contracts holds beside them.
- In `tests/rattlebell.json`, the dependency `"rattlebell__<name>": { "path": "../packages/<name>" }`, then
  `bell install` in `tests/` to renew the lock.
- In `tests/src/main.rt`, the line `mod <name>;` and, in `main`, the call `<name>::run();` on a line of its own, and
  the module `tests/src/<name>.rt`.
- A program in `tests/refused/<name>/` where the package promises that something does not compile, as rule 7 says.
- A program that the package brings, which `bell run <program>` starts in each project that depends on it, in
  `packages/<name>/bins/<program>/`, with `src/main.rt`, a dialect module. It has no manifest of its own, uses the
  dependencies of the package, and names the library by its crate name.
  `scripts/check-verified-build.sh programs packages/<name>/bins/<program>` proves it, and its shares in CI take it in by
  themselves.
- In `README.md`, a link to the README of the package in its row under "The packages", which says that it stands.
- The section of that version in `CHANGELOG.md`, which comes with the pull request that adds the package, once its number
  is known, so that the package stands on `main` ready for its release tag.
- An example is a private program in `examples/<name>/`, with its own manifest and lock and the compiler that
  `tests/rattlebell.json` pins. `scripts/check.sh` builds it, and the verified build checks it. A frontend in it is
  built in no check: its built files stay out of the repository, and the module comment of `main.rt` says how to build
  it.

  **Differs:** with the argument `test` it checks itself, and `scripts/check.sh` runs it so. An example here is a whole
  application, and how to test one is a part of what it shows.

## The smallest example

`needs_quotes` in `packages/rattlevel_postgres/src/array.rt` is the smallest function here that is proven end to end. It
decides whether an element of an array stands in quotes. Its contract says for which elements the answer is yes, in the
words of `specs/Array.antt`, which follow the documentation of PostgreSQL. `proofs/Array.antt` holds the proof, a case
for each branch of the code, and `#[total]` says that it always ends and never panics. The README of the package says
what that proves, and what stays open. The function is private, so the package has no `lemmas/`: `hex` of
`rattlebell/fundamentals` is a small package with laws for its callers.
