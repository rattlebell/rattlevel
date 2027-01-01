# @rattlebell/rattlevel_app

The application of the web framework rattlevel: how a process serves what [`rattlevel_http`][rattlevel_http] answers.
It reads the configuration, builds the services, opens the socket, writes a line for each request, runs what recurs,
and ends in order when the process is told to end. Its cache and its locks keep what many requests share, and its rate
limit refuses those who ask too often. The same binary runs the commands of the application.

A public function is total where `#[total]` stands before it, as before most of those of `Limit`, `Standing`, `Backoff`,
`Retry`, `Lottery`, and `Exit`. Every other one is partial, so a `#[total]` caller cannot call it yet.
[What is proven](#what-is-proven) says what holds of them. Under 0.x a minor version may break the API.

## Example

```rust
use rattlebell__rattlevel_app::{config, sockets, Application, Env, FromEnv, ServerAddress, Service, Services};
use rattlebell__rattlevel_http::{Path, Router, Routes};

sockets!(Listening, Stream);

config! {
    pub struct AppConfig {
        pub address: ServerAddress,
        pub greeting: String = "APP_GREETING" or "Hello".to_string(),
    }
}

#[derive(Clone)]
struct Greeting(String);

async fn greet(Service(greeting): Service<Greeting>, Path(name): Path<String>) -> String {
    format!("{}, {}!", greeting.0, name)
}

fn define_routes(routes: &mut Routes) {
    routes.get("/hello/{name}", greet);
}

fn build_application(config: &AppConfig) -> Application {
    Application::new(Router::new().routes(define_routes))
        .services(Services::new().value(Greeting(config.greeting.clone())))
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let config = AppConfig::from_env(&Env::load()?)?;
    build_application(&config).run::<Listening>(config.address.socket())?;
    Ok(())
}
```

[`examples/hello`][hello] is a whole small application, with a page, a form, a middleware, and its test.

`sockets!` writes the sockets of `beasync` into the program, and `connector!` what opens those of its clients, such as
the one of a mail server. Both are types of [`net_async`][net_async], which each client of rattlebell takes:

```rust
sockets!(Listening, Stream);
connector!(Connecting, Stream);

async fn open_client(handle: Handle) -> Result<Client> {
    Ok(Client::new(&handle, Connecting, Settings::default())?)
}
```

A program that serves nothing declares the socket alone, by `sockets!(Stream)`. The macros reach `beasync` through this
package, which gives it on with its `Handle`, so a program need not list it.

## Configuration

`config!` declares a struct whose fields name their variables. `or` gives the value of one that is not set, an `Option`
is `None` then. A field without a key is a section, a type that reads its own variables by the trait `FromEnv`, such as
another struct of `config!`:

```rust
config! {
    #[derive(Debug, Clone)]
    pub struct AppConfig {
        pub port: u16 = "APP_PORT" or 8000,
        pub key: Secret<String> = "APP_KEY",
        pub name: Option<String> = "APP_NAME",
        pub mail: MailConfig,
        pub search: Option<SearchConfig>,
    }
}
```

- **Every fault comes at once, by its key and never with its value**, such as `APP_PORT: expected an integer, found a
  text`, in the `Faults` of `rattlevel_http`. A program reads its configuration first, before it builds its router, and
  hands it on as an argument.
- A section with a rule over several variables writes its `FromEnv` by hand. A `FieldReader` reads them and keeps what
  the variables and the rule have wrong, so that these faults come at once too.
- A section with the trait `OptionalSection` may be left out, as an `Option` of it. It says whether one of its variables
  is set, as by `["SEARCH_URL", "SEARCH_KEY"].iter().any(|key| env.is_set(key))`, or one written by hand by
  `FieldReader::is_any_set`. Where none is, the field is `None`, and where one is, every fault of the section is told.
- `ServerAddress` is the section for where the application listens: an IP address with its port, as `APP_ADDRESS` says,
  or `127.0.0.1:8000`, which this machine alone reaches. `socket` gives it for `run` and `main`.
- `Env::load` reads the variables of the process and below them those of the file `.env` in the folder the process runs
  in. The process wins. An empty variable counts as one that is not set.
- In a `.env` file nothing is expanded: a `$` stands for itself. Its faulty lines come at once too, by their numbers,
  and one of more than a mebibyte is refused. The doc of `Env` says the whole format.
- `Secret<T>` gives its value by `expose`, and to the rules of an input by `FieldType::inner`. A debug print, an error,
  and a log write `[redacted]`. It has no comparison, since one that stops at the first difference tells a client the
  value by its time.
- A password in an input of `rattlevel_http` is one too, as `password: Secret<String> = [required, min_length(12)]`. The
  rules judge the value itself, and it is never among the old input that a form gets back.
- `Environment` is a section that a package can share: `local`, `testing`, `staging`, or `production`, as `APP_ENV`
  says. One that is not set is `production`, so what an application forgot to say opens nothing: a developer writes
  `APP_ENV=local` into the `.env`. Every package that treats production otherwise asks this type.
- `Env::prefixed("REPORTS")` holds the variables that begin with `REPORTS_`, each by the rest of its name. So one type
  reads several of a kind, such as two databases, and a fault still names the whole variable. What says something of
  the whole process has no prefix, such as `APP_ENV`, so its type reads it by `Env::unprefixed`. A `FromEnv` written by
  hand takes its faults from `Env::missing` and `Env::misfit`.
- A test gives its own variables by `Env::of`.

## Services

A service is what a handler needs beside its request, such as a pool of connections. `Services` says how each is made:

| Method            | Makes it                                                               |
| ----------------- | ---------------------------------------------------------------------- |
| `value(service)`  | not at all: it is there                                                |
| `single(factory)` | once, before the first request                                         |
| `scoped(factory)` | once in each request that asks for it, at the first time it does       |

A factory is an async function whose arguments are the services it needs, up to eight, and so is each hook and each
tick. The order in the list never counts:

```rust
async fn connect(address: DatabaseAddress, log: Log) -> Result<Database> { … }

async fn find_visitor(parts: RequestParts, database: Database) -> Result<Visitor> { … }

let services = Services::new().value(address).single(connect).scoped(find_visitor);
```

A handler takes one by `Service<T>`. What is missing, needs itself, stands twice, or needs a request where there is
none is a fault of the start, and all of them come at once with the faults of the routes.

A service is a plain struct with a `Clone`, without type parameters, as a value of the state is. It is cloned for each
use, so it holds what is shared behind an `Arc`.

Ten are there without a word: the `Handle` of the runtime, the `Log`, the `Background`, the `Events`, the `Caller`,
`Stopping`, the `Tracer`, the `Urls` of the router, and in a request its `Context` and its `RequestParts`. Those are the
head of the request, with its headers and with what the middleware put into its extensions until the service is made,
such as who signed in. A command has its `Console` beside them. By the `Urls` a job, a command, or a hook writes the
link of a mail as a handler does.

`services`, `commands`, and `listeners` of an `Application` add to what earlier calls gave, and each of the three lists
takes another one by `join`. So every part of an application can give its own:

```rust
Application::new(router)
    .services(Services::new().single(connect).join(guests::services()))
    .commands(guests::commands())
    .listeners(guests::listeners())
    .services(orders::services())
```

The order of the services never counts. That of the commands is the one of the help, and listeners of one event run in
theirs. A service that two lists give is a fault of the start, and so is a command.

## The log

`Logger` says where the lines go, which, and in which form: from `info` on, as a line for a person, or as JSON after
`as_json()`. Where it names no output, those of the server go to the standard output, and those of a command to the
standard error. `Log`, an argument of a handler and a service of a factory, writes them:

```rust
log.with("order", 7).info("the order is paid");
log.with_error(&error).warn("no mail went out");
```

- **One line stands for each request**: its method, the pattern of its route, the status, the time it took, its
  `RequestId` where the router gives one, and what a handler or a middleware added to the `Context` by `add`. Every
  line of the `Log` of a request carries the same trace and the same values.
- **That line holds no path, no query, no header, and no address of the client**, since each can hold a personal value.
  Of an error it holds the detail of a 5xx alone, and `with_error` writes of any other its status, on every line. So
  the text of an error that an application turns into a 500 by `?` goes to the log: keep personal values out of the
  `Display` of an error type.
- A request that brings a `traceparent` goes on with that trace, and `context.span().traceparent()` hands it to the
  next service, with `context.span().state()` as `tracestate` where it is not empty.
- `Application::on_span` gives each span to a function, for an exporter: that of each request, and those a service
  writes. The crate `rattlebell__tracing`, which this package gives on, writes the spans as OTLP by `otlp_traces`.
- A line is written whole, before the call returns. An output that is slow slows the request down, and one that is
  closed drops the line. Where an output breaks off within a line, the next one still begins on a line of its own.

### The spans of a service

What asks another program, such as a database, writes a span around each question, by the service `Tracer`:

```rust
let mut span = tracer.start(SpanKind::Client, "map", "find place");
let place = map.find().await.inspect_err(|error| span.fail(&error.to_string()))?;
```

- The span ends with its drop, so it has the time of the work also where the work is cut in the middle.
- In a request it lies below the span of the request, and so it does in a listener that the request calls. A single
  service takes its `Tracer` before any request, so its spans begin traces of their own: one that shall show in the
  trace of a request lets the handler give it the `Tracer` of that request.
- Its name, its attributes, and its failure go to whoever reads the traces, so they hold no value of a client and no
  secret.
- Without `on_span` it costs nothing: no span is made, and no clock is read.

## Start and stop

`run` takes the address and does the rest: it builds the services, runs the hooks of `on_start` in their order, binds,
and serves until `SIGTERM` or `SIGINT`. Then it takes no more connections, lets the running requests end within
`deadlines.stop` of its settings, runs each tick a last time, and then runs the hooks of `on_stop` in reverse, each once
no work is left in the `Background`. An address that is taken is told after the start, and the application is stopped in
the same order. No deadline stands around a tick, a hook, or that work, and a signal during the start counts once the
start has ended.

A second signal ends `run` at once, also where a factory, a hook, or a task holds its thread: with the fault that ended
the application before, or else with `RunError::Cut`, which holds the signal. The end of `main` then ends the process,
with all that still runs.

Once the application has stopped, or did not start, `run` waits for the tasks it spawned to give their workers back, for
at most `deadlines.stop`. So a task that never does holds up no program whose start failed: it ends with its fault, and
what supervises it can start it again.

- The hooks form one list. One of `on_stop` runs if what stands before it in the list ran, also where the start fails
  later.
- `every(name, period, tick)` runs a function again and again inside the process, a period after its last end, so it
  never runs beside itself. One that fails is logged, and the next run comes. Two processes of one application each
  have their own ticks.
- `serve` is the same for a program with a runtime of its own, until a future of its choice is ready. Await it, `join`
  it with what goes on beside it, or spawn it as a task.

### What has no end of its own

A connection that a handler took over, work in the `Background` that repeats itself, and a command such as the worker of
a queue go on until the application stops. They take the service `Stopping`, and end by themselves once it is told:

```rust
async fn refresh(rates: Rates, handle: Handle, stopping: Stopping) -> Result<()> {
    while !stopping.is_told() {
        rates.load().await?;
        race(stopping.wait(), sleep(&handle, Duration::from_secs(60))).await;
    }
    Ok(())
}
```

- It is told as soon as the stop begins, before the ticks run a last time and before anything waits for what still runs,
  and also where the start fails. In a command the first signal tells it, and the end of the command, for the work it
  left.
- What does not listen has the end it had before: a connection is cut at `deadlines.stop`, and work in the `Background`
  holds the stop up until a second signal.
- A tick that takes it can cut a long run short. Its next run is then the last one, after the last request.
- `Stopping` only hears. In the test of a function that takes one, a `Stopper` tells it: `stopper.stopping()` is the
  argument, and `stopper.tell()` the stop.

## Work after the response

`Background` runs what the answer need not wait for, such as a mail. The stop waits for it, and a failure is logged
under its name, with the values of the request that left it:

```rust
async fn register(Service(background): Service<Background>, Json(guest): Json<Guest>) -> Result<Status> {
    background.run("welcome mail", send_welcome(guest)).await;
    Ok(Status::CREATED)
}
```

At most 1024 run at once. Past that, and after the stop, the work runs inside the call, which then ends with it, so a
flood of requests slows itself down. Such work is cut where its request is, as at the deadline of the stop, and the log
says so. All of it lives in this process alone, so a crash or a second signal loses it too. What must not be lost
belongs into a queue.

## Several futures at once, and a chance

`within` gives one deadline to all that a handler waits for, and answers a 504 at its end. `join` and `join_all` of
`beasync` make one future of several, which then run at the same time:

```rust
let counting = join(database.count_users(), database.count_orders());
let (users, orders) = within(&handle, Duration::from_secs(2), counting).await?;
```

They run in the task of the request, so they may borrow from it, and all of them are cancelled at the deadline. A client
that leaves cancels nothing here: a handler that has not answered yet goes on to its end, and holds its connection for
as long, so what can take long gets a deadline. Only the function of a streamed body is dropped with its client. What
has to go on after the answer belongs into the `Background`.

`Lottery::new(1, 100)` wins one time in a hundred, for work that need not come each time, such as a cleanup, and `draw`
says whether it does now. A service is found by its type, so each job wraps its chance in a type of its own, such as
`struct CleanupChance(Lottery)`, which holds `Lottery::always()` or `Lottery::never()` in a test.

## The cache

`Cache` keeps values as JSON in a store, each for a time. `Cache::in_memory` is the factory of one in a `MemoryStore`,
and `Cache::new(store, background)` makes one over any other store:

```rust
let services = Services::new().single(Cache::in_memory);

async fn list_guests(Service(cache): Service<Cache>, Service(guests): Service<Guests>) -> Result<Json<Vec<Guest>>> {
    let life = Life::fresh(Duration::from_secs(60)).stale(Duration::from_secs(600));
    Ok(Json(cache.get_or_make("guests", life, load_guests(guests)).await?))
}
```

| Call                                      | Does                                                                |
| ----------------------------------------- | ------------------------------------------------------------------- |
| `get(key)`, `put(key, &value, life)`      | reads a value, and keeps one                                        |
| `get_or_make(key, life, make)`            | reads the value, or awaits `make` and keeps what it gives           |
| `remove(key)`, `clear()`                  | removes one value, and each value of the view                       |
| `prefixed(prefix)`                        | is the view of what lies below the prefix                           |
| `tagged(&[tag, …])`, `forget_tag(tag)`    | is the view of what has the tags, and forgets all that has the tag  |
| `counters(name)`: `add`, `look`, `forget` | counts by a key, each addition in one step, up to an end that stays |

- **One makes the value for all who ask at the same time**, and the others get the same value or the same error. Where
  the call of the maker is cut, as by a `within` around it, the next one makes the value. Without such a deadline all
  of them wait for a `make` that hangs, also once its client has left.
- **A stale value is given at once** while one new one is made in the `Background`. Where that fails, the stale one
  stays until its end. A `Duration` in the place of a `Life` is a value that is never stale.
- **A change counts more than a value that is being made**: one that this process makes while a `put`, a `remove`, or a
  `clear` comes goes to those who asked for it, and is not kept.
- **A cache that is broken ends no request**: `get_or_make` logs the fault of the store and makes the value. Every other
  call gives an `Err`. A value of another type than the one asked for, such as one that a former version of the program
  kept, counts as none. A value without a JSON, or with one that the parser of `serialize` does not read again, since it
  nests too deep or repeats a key, is an `Err` where it is kept.
- **A key can hold what a client sent.** It reaches no entry but its own, below its own prefix, and makes no key of more
  than 128 bytes for each part of it. No key and no value goes to the log.
- **A tag is right with every store**, since it is no list of keys: it is a random version in the store, which is a part
  of each key below the tag. `forget_tag` writes a new one, and nothing finds the values under the old one any more. A
  store that loses the version loses the values with it. Each call of a tagged view reads each of its tags first, and a
  tagged value lives for at most thirty days.

`MemoryStore` keeps at most 10,000 entries and 64 MiB of keys and values, or what `bounded` says, and throws out what
was used the longest ago. So a client that picks the keys never makes it grow, but it can push out what others need: a
counter that protects something gets a store of its own. `MemoryStore::bounded(0, 0)` keeps nothing, for a test that
has to see each value made.

## The rate limit

`RateLimiter` counts attempts against limits, by the counters of a cache. `RateLimit` is the middleware that does so for
each request of a route or a group, and asks a function of the application for the limits:

```rust
let services = Services::new().single(RateLimiter::in_memory);

async fn limit_visitor(parts: RequestParts) -> Result<Vec<Limit>> {
    let minute = Duration::from_secs(60);
    Ok(vec![Limit::new("pages", 60, minute).by_client(parts.client_ip()), Limit::new("all pages", 6000, minute)])
}

routes.get("/guests", list_guests).middleware(RateLimit::new(limit_visitor));
```

The function takes its arguments as a handler does, so a limit can go by who has signed in, and no limits let the
request pass. One request too many is answered with a 429 and `retry-after`. Each answer says in `x-ratelimit-limit` and
`x-ratelimit-remaining` how the limit stands that has the fewest attempts left, and that of the middleware next to the
handler counts. A handler asks the same limiter itself:

```rust
async fn sign_in(Service(limiter): Service<RateLimiter>, parts: RequestParts, Json(login): Json<Login>) -> Result<()> {
    let (minute, client) = (Duration::from_secs(60), parts.client_ip());
    let account = Limit::new("login", 5, minute).by(&login.email).by_client(client);
    let all_accounts = Limit::new("logins", 50, minute).by_client(client);
    limiter.take(&[account.clone(), all_accounts]).await?.admit()?;
    check_password(&login).await?;
    limiter.forget(&[account]).await
}
```

- **The limits are asked in their order, and the first that is exceeded ends the count.** So the narrowest stands first:
  behind one for all, a client that is refused would use up what the others need.
- **A limit is as good as its key.** A client that picks the key has a new limit with each one, and a key such as an
  email lets a stranger use up the attempts of somebody else. `by_client` takes the address, or the first 64 bits of one
  of IPv6. Those behind one address share a limit, and a client with more networks has more of them, against which a
  limit for all stands. That one has its price too: enough clients together lock out everyone.
- **A success forgets only the limit whose key names what it has proven**, such as the account and its client above. A
  client with an account of its own would empty one by the client alone between two guesses at that of somebody else.
- **A limiter in memory has a store of its own**, so that no kept value pushes out its counters. A client with enough
  addresses still can, since that store is bounded, and a counter that is lost opens a new window. Over a store that
  throws out nothing, such as one in Redis under `noeviction`, `RateLimiter::over` is the factory of a limiter that
  counts beside the values of the `Cache` among the services.
- **Where the store cannot be asked, nobody passes**, and the answer is a 500. A handler that wants it otherwise decides
  on the `Err` of `take`.

## Locks

With `Locks`, one of many does something while the others see that it does. A lock has a name, an owner, and an end:

```rust
let services = Services::new().single(Locks::in_memory);

async fn send_report(Service(locks): Service<Locks>, Service(reports): Service<Reports>) -> Result<&'static str> {
    match locks.run("report", Duration::from_secs(60), reports.send()).await? {
        Some(sent) => sent.map(|_| "Sent."),
        None => Ok("Another one sends it."),
    }
}
```

- `run` holds the lock as long as the work runs, and extends it on the way. So the time says how soon another one may
  begin once this process is gone, and not how long the work may take. Where the lock is lost, such as with its store,
  the work is dropped where it stands, and `run` gives an `Err`.
- `take` gives the `Lock` itself, for what frees it later or lets it end. `wait` takes one once it is free, within a
  patience. Those who wait have no order.
- **A lock ends by itself**, so one whose owner is gone blocks nobody for ever. Work beside a `Lock` of `take` that may
  last longer calls `lock.extend` in time, and stops where that gives `false`. The drop of a `Lock` frees nothing, since
  a drop cannot wait for a store.
- `lock.owner()` is a random text by which `locks.release` frees the lock in another process. Whoever knows it can do
  so, and it goes to no client.
- `Locks::in_memory` keeps them in a `MemoryLocks`, and `Locks::new(store, handle)` in any other store. A `MemoryLocks`
  holds at most 10,000 locks, and gives an `Err` for one more, since it gives up none before its end.

## Events

An event says that something happened, and whoever fires it need not know who hears it. It is a plain struct with a
`Clone`, and a listener is an async function of the event and of services. All of them stand in one list:

```rust
#[derive(Clone)]
struct OrderPaid {
    order: u64,
}

async fn reserve_goods(event: OrderPaid, stock: Stock) -> Result<()> { … }

async fn tell_accounting(event: OrderPaid, accounting: Accounting, log: Log) -> Result<()> { … }

let application = Application::new(router)
    .services(services)
    .listeners(Listeners::new().on(reserve_goods).on_or_log(tell_accounting));

async fn pay(Service(events): Service<Events>, Path(order): Path<u64>) -> Result<Status> {
    events.fire(OrderPaid { order }).await?;
    Ok(Status::NO_CONTENT)
}
```

- **The listeners of an event run one after the other, in the order of the list**, and `fire` returns after the last. To
  answer before them, fire the event in the `Background`.
- **What a fault does stands in the list.** An `Err` of one added by `on` goes to whoever fired the event, and none
  after it runs, but what those before it did stays done. An `Err` of one added by `on_or_log` is logged, and the next
  runs.
- A listener with parameters is a closure that holds them, or a type that implements `AsyncFunction` for the event and
  its services. The doc of `Listeners` shows one.
- A listener runs outside of the request, so it can need no scoped service, and the event holds what it has to know. Its
  `Log` is the one of the request all the same. A service that a listener lacks is a fault of the start.
- `Application::record_events(&recorder)` is for a test: each event is recorded and no listener runs, and
  `recorder.of::<OrderPaid>()` gives those of a type.

### Listeners of other packages

A package brings a listener of a kind of its own as a function around another one, such as `on(queued(send_receipt))`:

- It gives a type that implements `AsyncFunction` for arguments of its own, which implement `LeadingArguments`. Their
  `needs` are the services of the package and those of the listener inside, so the start tells what either lacks.
- What runs the listener later, such as the worker of a queue, takes the service `Caller` and gives it the listener and
  the event: `caller.call(&listener, event)?.await`. `Events` tells its listeners in the same way, so a listener sees no
  difference but the `Log`, which is that of whoever calls.
- One that does the same with each event, such as sending it to browsers, is a generic async function whose bound is a
  trait of the package: `on(broadcast::<OrderPaid>)`.

### What a call brings

Whoever calls functions by the `Caller` can give a call more than the services, as a worker does for each job:

```rust
let caller = caller.within(&log.with("job", &id)).with(Attempt::new(2));
caller.call(&send_invoice, job)?.await?;
```

- `within` calls in another log, so each line that the function and its services write names the job.
- `with` puts a value among the services for this call alone: `send_invoice` takes the `Attempt` as it takes a service.
  A `Caller` that the function takes brings the value no further.
- The start does not know such a value and would miss it. So the list of these functions leaves
  `ServiceKey::of::<Attempt>()` out of the needs that it tells.

## The console

The binary of an application runs commands beside the server. A command is an async function with a name and a line for
the help. It takes services as a hook does, and before them the struct of `arguments!` that its words are read into:

```rust
arguments! {
    pub struct PruneArguments {
        /// The team whose guests go.
        pub team: String = argument "TEAM",
        /// How many days a guest stays.
        pub days: u32 = option "days" or 30,
        /// Says who would go, and keeps them.
        pub is_dry_run: bool = flag "dry-run",
    }
}

async fn prune(arguments: PruneArguments, guests: Guests, console: Console) -> Result<()> {
    let old = guests.older_than(&arguments.team, arguments.days).await?;
    console.table(&old)?;
    if !arguments.is_dry_run && console.confirm("Delete them?", false).await? {
        guests.delete(&old).await?;
    }
    Ok(())
}

let commands = Commands::new().add_with("guests:prune", "Deletes old guests.", prune);
let application = Application::new(router).services(services).commands(commands);

fn main() -> Result<ExitCode, Box<dyn Error>> {
    let config = AppConfig::from_env(&Env::load()?)?;
    Ok(build_application(&config).main::<Listening>(config.address.socket()))
}
```

- **A field says how its words are given**: an `option` takes one value and `options` any number of them, a `flag` says
  whether it stands, an `argument` is a word by its place, and `rest` are the words behind the last one.
- **`main` reads the words of the process.** `serve`, and no word at all, is the server as `run` serves it. `help` lists
  the commands, and `help guests:prune` or `guests:prune --help` shows what one takes, from the doc comments of its
  struct.
- **Words that do not fit end the process before any service is built.** Those of a wrong type and those that are
  missing come at once, by their names and never with what was given. A secret does not belong into them all the same,
  since every user of the machine sees the words of a process. An empty word never counts as left out, since a script
  gives one where a variable of it is not set: an `Option` refuses it, and a `String` holds the empty text.
- **Results go to the standard output**, by `show` and `table`, and with `--json` it holds JSON alone, a value on each
  line. The log of a command goes to the standard error, unless the `Logger` names an output.
- **Each question has a safe answer.** It stands where nobody can answer: with `--no-questions`, and where the standard
  input or the standard error is no terminal. So a command never waits for an answer in a pipe or in a schedule.
- What a command writes shows control characters and the marks that reorder text as escapes, since a text that a client
  sent could steer a terminal or deceive its reader. In JSON they are escapes of JSON, so a program reads the same text.
- **A command has the single services, after every check of the start**, so a fault of a route is told here too. No hook
  and no tick runs around it, since these belong to the server. The work it leaves in the `Background` is waited for.
- The first signal drops a command where it stands. One that has to end in order, such as the worker of a queue, takes
  the service `Stopping`, and then nothing but its own end or a second signal ends it. A signal that comes while the
  services are built counts once they stand, before the command does anything.

`main` gives the exit code of the process:

| Exit code     | Says                                                                                               |
| ------------- | -------------------------------------------------------------------------------------------------- |
| 0             | the command gave `Ok(())`, or the server stopped in order                                          |
| 1             | the command gave an `Err`, whose detail the standard error shows, or the start or the stop failed  |
| 2             | the words do not fit                                                                               |
| 128 and above | a signal dropped the command, or a second one cut a command or the server short, and its number is |
|               | the rest: 130 after Ctrl-C, 143 after `SIGTERM`                                                    |
| any           | the command gave `Ok(Exit::new(code))`                                                             |

`command` runs one in a test, without a process, and with the lines that somebody would type:

```rust
let ran = build_application(&config).command(&handle, &["guests:prune", "red"], &["yes"]).await;
assert_eq!((ran.code(), ran.output()), (0, "name\nAda\n"));
```

### The commands of every application

An application has two commands by itself, beside `serve` and `help`, and names neither in its list:

| Command                                      | Does                                                                  |
| -------------------------------------------- | --------------------------------------------------------------------- |
| `route:list [--path TEXT] [--method METHOD]` | shows each route: its methods, its path, its name, and its middleware |
| `cache:clear [--force]`                      | empties the cache, where the application has a single service `Cache` |

- **`route:list` looks at the application and does not run it.** `main` reads the configuration and builds the router as
  ever. Then every check of the start runs, and the list comes before the first factory and before any hook. So it works
  while the database or another service is away. An application with faults tells them in the place of the list.
- `--path` takes a part of the path as the route has it, such as `/admin` or `{user}`, and `--method` a method that the
  route answers. The routes that packages add are in the list. A fallback is not, since it has no path.
- The middleware stand from the outside in, by the `NAME` of each. One without a name is `unnamed`, as every function
  is. Those of `Router::global` stand once, in the line `Around every request` below the table.
- **`cache:clear` calls `clear` of the service `Cache`.** The locks, the limits of requests, every other counter, and
  the sessions stay, also where they lie in the same store.
- **In production it asks first**, and clears nothing without a yes: it fails then, so that no script goes on as if the
  cache was empty. Where nobody can answer, it takes `--force`. `Application::environment` says where the application
  runs, such as by `.environment(config.environment)`, and one that does not say it counts as production.
- A cache in memory belongs to one process, and the command is a process of its own. It says so then, since a server
  that runs keeps its values until it starts anew.
- **A command of the application goes in the place of a given one with its name**, so an application that had a
  `cache:clear` before this package keeps its own. `serve` and `help` alone are names that no command can have.

### Commands without the application

Some commands have to run where the application cannot start, such as one that makes the key which its configuration
lacks, or one that checks the program itself. `run_alone` runs them before anything else is read:

```rust
/// Both calls below ask it, so the two lists are one.
fn lone_commands() -> Commands {
    Commands::new().add("test", "Checks the application.", check).join(rattlevel_auth::commands())
}

fn build_application(config: &AppConfig) -> Application {
    Application::new(router).services(services).commands(commands).commands(lone_commands())
}

fn main() -> Result<ExitCode, Box<dyn Error>> {
    if let Some(code) = lone_commands().run_alone() {
        return Ok(code);
    }
    let config = AppConfig::from_env(&Env::load()?)?;
    Ok(build_application(&config).main::<Listening>(config.address.socket()))
}
```

- It is `None` where the first word of the process names none of them, and checks nothing then. By the second call
  `help` shows them, and each start checks them.
- Such a command has the `Console` and the services that this package gives, and no other. Its `Urls` know no route.
- Its exit code, its signals, and its faults are those of `main`. What a command of the list lacks and two of one name
  are told together, with the exit code 1, before any of them runs.

A program that has commands and no server at all, such as a tool that writes files, ends its `main` with that of the
list. Its commands have the same services. It has no `serve`, no `route:list`, and no `cache:clear`, and no word at all
shows its help:

```rust
fn main() -> ExitCode {
    Commands::new().add_with("guests:export", "Writes the guests into a file.", export_guests).main()
}
```

### Commands of other packages

A package gives its commands as `Commands`, such as `queue:work` and `migrate`, and an application adds them by `join`:

```rust
Commands::new()
    .add("guests:count", "Counts the guests.", count_guests)
    .join(rattlevel_queue::commands(&jobs()))
    .join(rattlevel_database::migrations::commands(migrations, seeders))
```

- A name is ASCII letters, digits, `-`, `_`, and `:`, so those of a package share a first part. Two of one name are a
  fault of the start.
- Their services are the package's own and those it asks the application for. What a command lacks is a fault of the
  start, whichever command is called.
- A command that calls functions of the application by the `Caller`, such as a worker the jobs of its queue, does not
  take their services itself. `Commands::calls` tells them with the name of the function, for the same fault:
  `commands.calls("the job SendInvoice", needs)`, where `needs` are those of its `LeadingArguments`.

## What is exact with several processes

A store that several processes share, which a package of its own brings, makes some of this hold for all of them:

| What                     | Holds for all processes                                                                  |
| ------------------------ | ---------------------------------------------------------------------------------------- |
| a counter                | yes: no two additions get the same sum, as long as the store does not lose the entry     |
| a rate limit             | yes, as `take` counts: in one window no more attempts pass than the limit says           |
| a lock                   | yes, up to its end by the clock of the store: work past its end is no longer alone       |
| `forget_tag`             | yes: what was asked for before it is never found after it, also a value still being made |
| `put`, `remove`, `clear` | but for a value that another process is making meanwhile: it is kept, and may be older    |
| one maker of a value     | no: each process makes its own, so what one alone may make takes a lock                  |
| the end of a value       | by the clock of the store, to a millisecond                                              |

The window of a rate limit opens with the first attempt and not by the clock, so around the end of one up to twice as
many attempts pass within the time, in one process as in several.

Two things of it are not exact, in one process either. `take` over several limits is one step for each of them, so an
attempt that a later limit refuses stays counted in those before it, and these let fewer pass than they say. And `look`
guards nothing: all who look before one of them counts see the same attempt left, and act on it together.

With the factories `in_memory`, each process has its own, so each one lets as many attempts pass as a limit says,
and a restart empties them.

## A store of its own

A package that brings a store implements `CacheStore`, `LockStore`, or both. The docs of the traits hold what each
function promises. These bind all of it:

- **A cache store may lose any entry, and never gives a wrong one**: none that has ended, was removed, or was replaced.
  A lock store may not lose a lock before its end, so the two are two traits, and a store that throws entries out where
  its memory is full is no `LockStore`.
- **`count`, and each function of a `LockStore`, is one step** for all who share the store, such as one statement of a
  database or one script of Redis.
- A `StoreKey` is printable ASCII with none of the signs that a pattern reads but `%` and `_`, and a `KeyPrefix` ends
  after a whole part, so `clear` compares the first bytes. A prefix of a cache without one is as long as `value:`.
- No key names the application. Where several share a database, the store keeps them apart, in `clear` too.
- `CacheStore::is_shared` is `true` unless the store says otherwise. One in the memory of its process says `false`, by
  which `cache:clear` tells that it reached no server that runs.
- Its errors hold no key, no text, and no owner, since they go to the log.

## A relay between processes

A `Relay` carries texts from one process of an application to all of them, such as an event for the pages whose
connections another process holds. `MemoryRelay` is the one for a single process: what it publishes, it receives, and
`other_end` stands for another process in a test. `RedisRelay` of [`rattlevel_redis`][rattlevel_redis] is the one
between processes, over the publish and subscribe of Redis. One over something else is a package of its own, which
implements `publish` and `receive`. The docs of the trait hold what each promises. These bind all of them:

- **A relay carries what may be missed.** A text arrives at most once, those of one publisher in their order, and one
  that is published while a process does not listen never reaches it. What must arrive belongs into a queue.
- **What waits for its reader is bounded**, by `MemoryRelay::MAX_BYTES`, 16 MiB, and by `MemoryRelay::MAX_TEXTS`,
  262,144. `RedisRelay` holds to the same two. Past them a `MemoryRelay` refuses the text with an `Err` of `publish`,
  while `RedisRelay`, whose publisher cannot know what waits elsewhere, loses it and says so by an `Err` of `receive`.
- The rest is that of a store: a relay keeps applications apart that share a server, and no error of it holds a text.

## Another try

`Retry` says whether to do again what failed: `Later`, `After` a pause that the service named, or `Never`. A package
that asks a service outside of the process puts one into the extensions of the `Error` it gives an application, as
`rattlevel_mail` does beside its `SendError`. So what decides on another try, such as the worker of a queue, reads them
all alike, and finds none where nobody judged:

```rust
let retry = error.extensions().get::<Retry>().copied();
```

`Retry::of_answer(status, retry_after)` is what the status of an answer over HTTP says, for a service of your own.
`into_error` makes the `Error` that holds it, with a detail for the log and the cause, where a `?` would keep the text of
the cause alone:

```rust
mailer.deliver(&email).await.map_err(|error| error.retry().into_error(&error.to_string(), error))?;
```

`Backoff` says how long to pause before it: always the same with `fixed`, twice as long each time with `doubling`, or as
a list says with `steps`. It counts no tries, so whoever tries again says when it is enough:

```rust
let backoff = Backoff::doubling(Duration::from_secs(1), Duration::from_secs(60));
sleep(&handle, backoff.pause_after(tries)).await;
```

The pause that a service named is the least one, so the longer of the two holds. A short one that it names each time
would else use up all tries within seconds.

## A test without a socket

`start` does all of the start but the socket, and gives the `Dispatcher` that the server would answer with, the log
around it. The `Client` of `rattlevel_http` asks it:

```rust
let config = AppConfig::from_env(&Env::of([("APP_GREETING", "Hi")]))?;
let started = build_application(&config).start(&handle).await?;
let client = Client::new(started.dispatcher().clone());
assert_eq!(client.get("/hello/Ada").await?.text()?, "Hi, Ada!");
started.stop().await?;
```

`replace` puts a value in the place of a service, for a test that takes the application as it is, but for its database
or its mailer:

```rust
let mailer = Mailers::new("test").with("test", outbox.clone()).from(sender).build(&log)?;
let application = build_application(&config).replace(mailer);
```

- The factory of that service does not run. What it needs is still built and still has to be there, so an application
  that lacks something fails in the test as it does at work.
- A scoped service is replaced in each request. What asks for it outside of one stays a fault.
- A type that nobody registered, a second value for one type, and a service that this package gives itself are faults
  of the start.
- A test reads the log by a `LogRecorder`, which `.log(Logger::to(recorder.clone()))` hands to the application and
  whose `text()` is all that was written, and the events by `record_events`.

## What an application has to know

- **A panic ends the process**, with every request in it. `rattlevel_http` says what that means for a handler, and it
  holds for every function and every future that the application hands to this package.
- A handler that blocks its thread holds up every request of that thread. Give such work to `handle.spawn_blocking`.
- `Application::run`, `Application::main`, `Commands::main`, and a `Commands::run_alone` that gives a code are the last
  call of a program: they take the signals before they start a thread, and fail where the program has started one before.
  The application runs and is dropped on threads of its own, never on that of the program's `main`.
- `sockets!(Listening, Stream)` stands once in the program, since the verified build of bell refuses a library that
  names a socket of `beasync`.
- The line of a request is written when its handler has answered. A body that streams and breaks later cuts the
  connection, and the line does not say so. A client that leaves before the answer cuts nothing: the handler runs to its
  end, and the line tells its answer. A request that is cut, such as by the deadline of the stop, has no line. Its span
  ends all the same, after those of its services, with an error that says so.
- `server(settings)` sets the deadlines and the number of connections. `limits.body` counts for nothing there: the
  limit of a body is that of `rattlevel_http`, with its middleware `BodyLimit`.
- `Env` and `Words` have no `Debug`, since they hold secrets. `Secret` has one that shows none, and no comparison, and
  so does `LockOwner`, which is a secret. `StartFault`, `StopFault`, and `RunError` have no comparison either, since
  they hold an `Error` of `rattlevel_http`, which has none, and `Context` has neither, since its clones share what is
  added to it. `ServiceKey` has no order, since the id of a type has none. The types that hold tasks, closures, a store,
  the end of a relay, or an output are no values, so they have neither. `FieldReader` is none either: it lives for one
  reading of an `Env`.

## What is proven

`bell check`, the verified build of bell, proves this, and no proof takes an axiom. Each function that it speaks of
always ends and never panics, but for `admit` of a `Standing` and `draw` of a `Lottery`, of which it proves what comes
out:

- **Which attempt is one too many.** One that was counted is refused exactly where the count, with itself in it, is
  above the limit, and one that would come now exactly where the count has reached it. What is told as left is the rest,
  so it is never more than the limit, and nothing where the attempt is refused. A counter below zero counts as an empty
  one, so a limit that lets none pass holds there too.
- **How several limits stand together.** An attempt is one too many exactly where it is for one of them, and what is
  left is the fewest that one of them has left. Behind a limit that is exceeded no other changes that, so nothing is
  lost where `take` and `look` ask no limit behind it. `admit` is `Ok` exactly where none is exceeded.
- **How long a client waits.** `wait` is the time that the store gives for the window of the limit that decides. It is
  zero where no limit was asked, and where an attempt would be the first one of a window, unless the limit lets none
  pass: then it is the whole window.
- **Whose attempts count together.** Limits of one name and one window share a counter only where they were given the
  same keys in the same order. So no key that a client picks counts for another one, and none but a limit without a key
  is that for all. Limits of two names, or of two windows that differ in whole milliseconds, never share one.
- **How long a pause is.** `Backoff::doubling` gives the first pause, twice as long for each further try, or the longest
  one where that is shorter. So no pause is above the longest, none is shorter than the one before it, and a first pause
  of zero stays zero, however many tries there were. `fixed` gives its one pause after every try. `steps` gives the
  pause at the place of the try, the last one behind them all, and zero for an empty list.
- **When another try makes sense.** `Retry::of_answer` says that it can succeed exactly after a 408, a 425, a 429, and
  each status from 500 to 599. A `retry-after` of digits alone is the pause in seconds, and a day where it asks for
  more, however many digits it has. Every other text gives `Later`.
- **When a lottery needs no chance.** No wins never win, and any other number of them that is not below `out_of` always
  does. `draw` is never an `Err` there.
- **The exit code after a signal** is 128 and the number of the signal, which fits for every signal.

`lemmas/Laws.antt` holds what follows for the proofs of a caller. Import it from
`Rattle.rattlebell__rattlevel_app.specs.Lemmas.Laws`: `never_above_longest`, `never_falls`, `zero_stays`,
`cap_is_unseen`, and `one_for_all` speak of the pauses, and `one_list` and `one_more_key` of the keys of a limit. The
others, `own_counters`, `exceeded_by_any`, `fewest_left`, and `exceeded_stays`, speak of what is private to the package
and can change with it, so they are no promise to the proofs of a caller.

What it does not show:

- **That a store counts right.** What a counter holds is the word of the store, and one that it loses opens a new
  window. Nor does a contract say that `take` and `look` ask the limits in their order, or that `take` stops at the
  first that is exceeded. The tests hold both.
- That no more attempts pass within any time of that length. Around the end of a window it is up to twice as many, as
  "What is exact with several processes" says.
- What a client gets that is refused: that the `Err` of `admit` is a 429 with its `retry-after`. The functions of
  `rattlevel_http` that make it state no contract, and the tests hold it.
- Which clients `by_client` takes for one. The text of a `Network` states no contract either.
- **That a lottery is fair.** One with a chance draws a ticket and wins exactly with one below its wins, but that the
  ticket is one of `out_of`, and each as likely, rests on `secure_random` and the kernel.
- That the process ends with the code of an `Exit`, and that whoever tries again pauses as long as it was told.
- Anything of the other functions, which state no contract so far.

## Not here

- No TLS and no HTTP/2: a proxy in front takes both, which `TrustedProxies` of `rattlevel_http` then names.
- No deadline for a handler but the one it sets itself by `within`, no reload without a stop, and no more than one
  process.
- No schedule by the time of the day, and no jobs that outlive the process: `every` counts from the start, and the
  `Background` ends with the process.
- No event that goes to browsers, which `rattlevel_broadcast` sends by a listener.
- No listener in a queue, and none that waits for the end of a transaction: they come with the packages of the queue and
  the database.
- No store of a cache or of locks over a database or Redis, which other packages bring, and no value without an end.
- No question for a secret, since nothing here turns the echo of a terminal off, no colours, and no progress. An option
  has no letter of its own, but for the `-h` of the help.
- No exporter of traces and no metrics.

## License

Apache License 2.0, see [LICENSE](LICENSE).

[net_async]: https://rattlebell.com/packages/rattlebell__net_async
[rattlevel_http]: https://rattlebell.com/packages/rattlebell__rattlevel_http
[rattlevel_redis]: https://rattlebell.com/packages/rattlebell__rattlevel_redis
[hello]: https://github.com/rattlebell/rattlevel/tree/main/examples/hello
