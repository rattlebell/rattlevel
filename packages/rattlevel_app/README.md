# @rattlebell/rattlevel_app

The application of the web framework rattlevel: how a process serves what [`rattlevel_http`][rattlevel_http] answers.
It reads the configuration, builds the services, opens the socket, writes a line for each request, runs what recurs,
and ends in order when the process is told to end.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet. Under 0.x a minor
version may break the API.

## Example

```rust
use rattlebell__rattlevel_app::{config, sockets, Application, Env, FromEnv, Service, Services};
use rattlebell__rattlevel_http::{Path, Router, Routes};

sockets!(Listening, Stream);

config! {
    pub struct AppConfig {
        pub address: String = "APP_ADDRESS" or "127.0.0.1:8000".to_string(),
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
    build_application(&config).run::<Listening>(config.address.parse()?)?;
    Ok(())
}
```

[`examples/hello`][hello] is a whole small application, with a page, a form, a middleware, and its test. A program names
`beasync` among its own dependencies, since `sockets!` writes the sockets of `beasync` into it.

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
    }
}
```

- **Every fault comes at once, by its key and never with its value**, such as `APP_PORT: expected an integer, found a
  text`, in the `Faults` of `rattlevel_http`. A program reads its configuration first, before it builds its router, and
  hands it on as an argument.
- A section with a rule over several variables writes its `FromEnv` by hand. A `FieldReader` keeps what the variables
  and the rule have wrong, so that these faults come at once too.
- `Env::load` reads the variables of the process and below them those of the file `.env` in the folder the process runs
  in. The process wins. An empty variable counts as one that is not set.
- In a `.env` file nothing is expanded: a `$` stands for itself. Its faulty lines come at once too, by their numbers,
  and one of more than a mebibyte is refused. The doc of `Env` says the whole format.
- `Secret<T>` shows its value to `expose` alone. A debug print, an error, and a log write `[redacted]`. It has no
  comparison, since one that stops at the first difference tells a client the value by its time.
- `Environment` is a section that a package can share: `local`, `testing`, `staging`, or `production`, as `APP_ENV`
  says. One that is not set is `production`, so what an application forgot to say opens nothing: a developer writes
  `APP_ENV=local` into the `.env`. Every package that treats production otherwise asks this type.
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

Four are there without a word: the `Handle` of the runtime, the `Log`, and in a request its `Context` and its
`RequestParts`. Those are the head of the request, with its headers and with what the middleware put into its extensions
until the service is made, such as who signed in.

## The log

`Logger` says where the lines go, which, and in which form: to the standard output, from `info` on, as a line for a
person, or as JSON after `as_json()`. `Log`, an argument of a handler and a service of a factory, writes them:

```rust
log.with("order", 7).info("the order is paid");
```

- **One line stands for each request**: its method, the pattern of its route, the status, the time it took, its
  `RequestId` where the router gives one, and what a handler or a middleware added to the `Context` by `add`. Every
  line of the `Log` of a request carries the same trace and the same values.
- **That line holds no path, no query, no header, and no address of the client**, since each can hold a personal value.
  Of an error it holds the detail of a 5xx alone. So the text of an error that an application turns into a 500 by `?`
  goes to the log: keep personal values out of the `Display` of an error type.
- A request that brings a `traceparent` goes on with that trace, and `context.span().traceparent()` hands it to the
  next service, with `context.span().state()` as `tracestate` where it is not empty.
- `Application::on_span` gives the span of each request to a function, for an exporter. The crate
  `rattlebell__tracing`, which this package gives on, writes the spans as OTLP by `otlp_traces`.
- A line is written whole, before the call returns. An output that is slow slows the request down, and one that is
  closed drops the line.

## Start and stop

`run` takes the address and does the rest: it builds the services, runs the hooks of `on_start` in their order, binds,
and serves until `SIGTERM` or `SIGINT`. Then it takes no more connections, lets the running requests end within
`deadlines.stop` of its settings, runs each tick a last time, and then the hooks of `on_stop` in reverse. An address
that is taken is told after the start, and the application is stopped in the same order. No deadline stands around a
tick or a hook, and a signal during the start counts once the start has ended.

A second signal ends `run` at once, also where a factory, a hook, or a task holds its thread: with the fault that ended
the application before, or else with `RunError::Cut`. The end of `main` then ends the process, with all that still runs.

Once the application has stopped, or did not start, `run` waits for the tasks it spawned to give their workers back, for
at most `deadlines.stop`. So a task that never does holds up no program whose start failed: it ends with its fault, and
what supervises it can start it again.

- The hooks form one list. One of `on_stop` runs if what stands before it in the list ran, also where the start fails
  later.
- `every(name, period, tick)` runs a function again and again inside the process, a period after its last end, so it
  never runs beside itself. One that fails is logged, and the next run comes. Two processes of one application each
  have their own ticks.
- `serve` is the same for a program with a runtime of its own, until a future of its choice is ready. Await it, or
  `join` it with what goes on beside it: the verified build refuses a program that spawns it.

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

## What an application has to know

- **A panic ends the process**, with every request in it. `rattlevel_http` says what that means for a handler, and it
  holds for a factory, a hook, and a tick too.
- A handler that blocks its thread holds up every request of that thread. Give such work to `handle.spawn_blocking`.
- `run` is the last call of `main`: it takes the signals before it starts a thread, and gives an error where the
  program has started one before. The application runs and is dropped on threads of its own, never on that of `main`.
- `sockets!(Listening, Stream)` stands once in the program, since the verified build of bell refuses a library that
  names a socket of `beasync`.
- The line of a request is written when its handler has answered. A body that streams and breaks later cuts the
  connection, and the line does not say so. A request that is cut at the deadline of the stop has no line.
- `server(settings)` sets the deadlines and the number of connections. `limits.body` counts for nothing there: the
  limit of a body is that of `rattlevel_http`, with its middleware `BodyLimit`.
- `Env` has no `Debug`, since it holds secrets, and `Secret` one that shows none and no comparison. `StartFault`,
  `StopFault`, and `RunError` have no comparison either, since they hold an `Error` of `rattlevel_http`, which has
  none, and `Context` has neither, since its clones share what is added to it. The types that hold tasks, closures, or
  an output, such as `Application`, `Services`, and `Log`, are no values, so they have neither.

## Not here

- No TLS and no HTTP/2: a proxy in front takes both, which `TrustedProxies` of `rattlevel_http` then names.
- No deadline for a handler, no reload without a stop, and no more than one process.
- No schedule by the time of the day, and no jobs that outlive the process: `every` counts from the start.
- No exporter of traces and no metrics.

## License

Apache License 2.0, see [LICENSE](LICENSE).

[rattlevel_http]: https://rattlebell.com/packages/rattlebell__rattlevel_http
[hello]: https://github.com/rattlebell/rattlevel/tree/main/examples/hello
