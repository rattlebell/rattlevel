# @rattlebell/rattlevel_redis

Redis and Valkey for the web framework rattlevel. It reads the connections of an application from its variables, opens
them at the start, and closes them at the stop. The cache, the counters, the rate limit, and the locks of
[`rattlevel_app`][rattlevel_app] and the sessions of [`rattlevel_auth`][rattlevel_auth] keep what they hold there, so
all processes of the application share it. Every other command goes by the client [`redis_async`][redis_async], which
this package gives on.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet. Under 0.x a minor
version may break the API.

It speaks to Redis from 6.2 up to 8, and to Valkey from 7.2 up to 9. CI runs the oldest and the newest of each.

## Example

`bell add @rattlebell/rattlevel_redis` adds it. A program lists it beside the other packages of rattlevel that it
names, but not `beasync`, since `sockets!` of `rattlevel_app` and `redis_connector!` reach that by themselves:

```rust
#![dialect(Rust)]

use std::time::Duration;

use rattlebell__rattlevel_app::{
    config, sockets, Application, Background, Cache, Env, FromEnv, Handle, ServerAddress, Service, Services, Tracer,
};
use rattlebell__rattlevel_http::{Result, Router, Routes};
use rattlebell__rattlevel_redis::{redis_connector, Redis, RedisConfig, RedisStore};

sockets!(Listening, Stream);
redis_connector!(Connecting, Stream);

config! {
    pub struct AppConfig {
        pub address: ServerAddress,
        pub redis: RedisConfig,
    }
}

async fn open_redis(config: RedisConfig, handle: Handle, tracer: Tracer) -> Result<Redis> {
    Ok(Redis::open(&handle, Connecting, &config, tracer).await?)
}

async fn open_cache(redis: Redis, background: Background) -> Result<Cache> {
    Ok(Cache::new(RedisStore::new(redis), background))
}

async fn count_words() -> Result<u64> {
    Ok(7)
}

async fn show_words(Service(cache): Service<Cache>) -> Result<String> {
    let words: u64 = cache.get_or_make("words", Duration::from_secs(60), count_words()).await?;
    Ok(format!("{} words", words))
}

fn define_routes(routes: &mut Routes) {
    routes.get("/words", show_words);
}

fn main() -> std::result::Result<(), Box<dyn std::error::Error>> {
    let config = AppConfig::from_env(&Env::load()?)?;
    Application::new(Router::new().routes(define_routes))
        .services(Services::new().value(config.redis).single(open_redis).single(open_cache))
        .on_stop(Redis::close)
        .run::<Listening>(config.address.socket())?;
    Ok(())
}
```

- `redis_connector!` declares the connector that `connector!` of `rattlevel_app` does, and writes beside it the call of
  the client, see "For packages that build on this one". The connector serves every other client too. A program that
  has one already adds the call to it by its name alone, `redis_connector!(Connecting)`. One that serves nobody, such
  as a worker, declares the socket alone, by `sockets!(Stream)`.
- `Redis::open` asks each server for an answer. **An application does not start without its servers**, and every
  connection that does not open is told at once, by its name and without its password.
- **`.on_stop(Redis::close)` stands first among the hooks.** The hooks of the stop run in reverse, so the others can
  still ask Redis. A call after the close is an `Err`.

## The variables

| Variable                 | Says                                               | Not set               | Inherited |
| ------------------------ | -------------------------------------------------- | --------------------- | --------- |
| `REDIS_URL`              | the server, the login, and TLS in one              | the next five say it  | as one    |
| `REDIS_HOST`             | the name or the address of the server              | `127.0.0.1`           | as one    |
| `REDIS_PORT`             | its port                                           | 6379                  | as one    |
| `REDIS_USERNAME`         | the user, who needs a password                     | the default user      | as one    |
| `REDIS_PASSWORD`         | the password                                       | no login              | as one    |
| `REDIS_TLS`              | whether it speaks TLS, by the roots of the machine | `false`               | as one    |
| `REDIS_DB`               | the number of the database                         | that of the URL, or 0 | alone     |
| `REDIS_PREFIX`           | the text before each key                           | none                  | alone     |
| `REDIS_CONNECT_MILLIS`   | how long a connection may take to be ready         | 5000                  | alone     |
| `REDIS_ANSWER_MILLIS`    | how long the answer to a command may take          | 10000                 | alone     |
| `REDIS_POOL_CONNECTIONS` | how many connections the pool has                  | 10                    | alone     |
| `REDIS_POOL_WAIT_MILLIS` | how long a call waits for a connection of the pool | 30000                 | alone     |

- A URL is `redis://[[user]:password@]host[:port][/database]`, or `rediss://` for TLS. What a password holds beside
  letters and digits is percent-encoded there.
- **A URL says the whole server.** So each of the five variables that follow it in the table is a fault beside it, since
  it would count for nothing. `REDIS_DB` can stand beside it, and counts before the database of the URL.
- A limit of 0 is a fault, since no call would get an answer then.
- Every fault comes at once, by its key and never with its value.
- **An application that also works without Redis** has the section as `Option<RedisConfig>`. It is `None` where none of
  these variables is set, so one that runs with the defaults of the table sets `REDIS_HOST` at least.
- A section read from an `Env::prefixed("SHOP")` has all of them behind that prefix, such as `SHOP_REDIS_URL`, and its
  faults name them so.
- What has no variable is set in the program: `config.redis.with_settings(|name, settings| …)` changes the settings of
  each connection. So `settings.with_tls_config(config)` trusts the roots of a private CA.

## Further connections

A further connection has a name, and the variables of the default one behind it: `cache` has `REDIS_CACHE_URL`,
`REDIS_CACHE_DB`, and so on. The application names them in a section of its own:

```rust
#[derive(Clone)]
pub struct Connections(pub RedisConfig);

impl FromEnv for Connections {
    fn from_env(env: &Env) -> std::result::Result<Connections, ConfigErrors> {
        Ok(Connections(RedisConfig::read(env, &["cache"])?))
    }
}

async fn open_cache(redis: Redis, background: Background) -> Result<Cache> {
    Ok(Cache::new(RedisStore::new(redis.connection("cache")?), background))
}
```

- **What its variables leave open is as the default connection has it.** The server is one group: a connection with a
  URL or a host of its own takes no port, no login, and no TLS from the default one, and one with neither takes all of
  them. Everything else is inherited one by one, also by a connection with a server of its own.
- The database in a URL is one that the connection says itself. A URL without one inherits it, so write `/0` where the
  other server has the database 0 alone.
- A port, a login, or TLS for a further connection without its host or its URL is a fault, since it would count for
  nothing.
- An empty variable is one that is not set, so it takes no inherited prefix away.
- **A name is a lower-case ASCII letter with lower-case ASCII letters, digits, and `_` behind it.** So no two
  connections share a variable. `default` is the name of the default connection. `Redis::open` refuses every other name
  and one that stands twice, before it connects.
- `RedisConfig::new(connection).with("cache", other)` makes the same without variables, and inherits nothing.
- One `Redis` is the service, and `redis.connection("cache")?` gives any other from it. `close` closes all of them.

## The prefix

No key says which application it is of. **Applications that share a database need a prefix each**, and so do two caches
of one application that shall not see each other.

- **No prefix may be the start of another's.** `shop` is the start of `shop2`, and a `clear` of the first cache takes
  the entries of the second. End each one with `:`, as `shop:` and `shop2:`.
- The stores put it before their keys. For every other command `redis.key("recent")` does so, and for a channel too.
- **The stores take the names that start with `value:`, `tag:`, `count:`, `lock:`, `record:`, and `record_of:`, and the
  name `record_end`.** An application and a package that builds on this one pick a start of their own for each other
  key. One written as `redis.key("value:x")` is gone at the next `clear`.
- A prefix may hold any text. One with `*`, `?`, `[`, or `\` makes a `clear` read more keys than it has to, and it
  removes none of them.

## The cache, the counters, and the rate limit

`RedisStore` is a `CacheStore`, so everything that `rattlevel_app` says of a `Cache` holds, and its counters are exact
for all processes. A rate limiter stands on such a cache:

```rust
async fn open_limiter(redis: Redis, background: Background) -> Result<RateLimiter> {
    Ok(RateLimiter::new(Cache::new(RedisStore::new(redis), background)))
}
```

- Each entry has an end. A key without one is none of the store: nothing is read there, and a counter starts anew over
  it.
- `clear` looks at every key of the database, about a thousand at a time. Others go on between two pages, but it takes
  its time in a large database. `forget_tag` writes one key.
- A write that got no answer is not sent again, since it could take the place of a later value. It is an `Err`.
- **A value of more than 32 MiB of JSON is an `Err`**, and `get_or_make` logs it and still gives the value. An
  application that lowers the limit of an answer by `with_replies` keeps its values below that one.

### A server that is full

The `maxmemory-policy` of a server says what it does once its memory is full.

- **With `noeviction` it takes no write.** A `put` and an addition to a counter are an `Err`, so a rate limit lets
  nobody pass. `get_or_make` logs the fault and still makes the value.
- **With every other policy it throws out keys.** A counter that is lost starts a new window, so a rate limit lets more
  attempts pass. The version of a tag that is lost takes the values below it along, and none is wrong.

So **counters, locks, and sessions belong on a server that throws out nothing**, and a cache may stand on one that does.
The policy holds for a whole server, so another database is not enough: the cache gets a further connection to a server
of its own.

## The locks

```rust
async fn open_locks(redis: Redis, handle: Handle) -> Result<Locks> {
    Ok(Locks::new(RedisLocks::open(redis).await?, handle))
}
```

- **`RedisLocks::open` asks the server for its policy, once.** Every policy but `noeviction` is an `Err`, also on a
  server without a limit of its memory, which may get one later. A server that does not tell is an `Err` too.
- `RedisLocks::unchecked(redis)` asks nothing. It is for a server that refuses `INFO` and of which you know that it
  throws out no key.
- **A lock lives on one server.** A failover to a replica that did not get it yet loses it, and so can a restart. Then
  two hold it at once. Where that must not happen, have the place that is written to refuse the older of two writers.
- An `Err` of the taking can leave a lock that nobody holds. It stays until its time ends, so take a lock for a short
  time and extend it.

## The sessions

`RedisRecords` is a `RecordStore` of `rattlevel_auth`, which keeps its sessions there, and whatever else the secret of a
client opens:

```rust
async fn open_records(redis: Redis) -> Result<Records> {
    Ok(Records::new(RedisRecords::open(redis).await?))
}

let services = Services::new().value(config).single(open_redis).single(open_records);
Application::new(router)
    .services(services)
    .every("ended records", Duration::from_secs(600), remove_ended_records)
    .on_stop(Redis::close)
```

- **Let `remove_ended_records` recur.** Redis ends no record by itself, since `rattlevel_auth` judges each end by the
  clock of its machine. Every process may do it, and each record goes once.
- **`RedisRecords::open` asks the server for its policy**, as `RedisLocks::open` does, and `RedisRecords::unchecked`
  asks nothing. A server that throws out keys signs users out, and forgets which sessions a user has.
- A server that is full refuses a new session and every change of one, and still reads and removes them.
- A record is the hash `record:<id>`. `record_end` holds all ids by their end, and `record_of:<kind>:<owner>` those of
  one owner. A write changes the three in one step.
- **The keys hold the owners, and the values what the application puts into a session.** So the server is as private as
  the sessions are.

## Commands of Redis

The client of a connection has every command, as `redis_async` says. `key` puts the prefix before a name, and `traced` a
span around the call. This is the way of a program, and a library takes `run`, as "For packages that build on this one"
says:

```rust
async fn remember(redis: &Redis, page: &str) -> Result<Vec<String>> {
    let key = redis.key("recent");
    redis.traced("LPUSH", redis.client().run(lpush(&key, &[page.as_bytes()]))).await?;
    Ok(redis.traced("LRANGE", redis.client().run(lrange(&key, 0, 9))).await?)
}
```

Several commands in one write, or as one step:

```rust
async fn visit(redis: &Redis, visitor: &str) -> Result<i64> {
    let (visits, visitors) = (redis.key("visits"), redis.key("visitors"));
    let batch = (incr(&visits), sadd(&visitors, &[visitor.as_bytes()]));
    let (count, is_new) = redis.traced("pipeline visit", redis.client().pipeline(batch)).await?;
    is_new?;
    Ok(count?)
}

async fn sell(redis: &Redis) -> Result<()> {
    let (stock, sold) = (redis.key("stock"), redis.key("sold"));
    let batch = (incrby(&stock, -1), incr(&sold));
    let (left, total) = redis.traced("transaction sell", redis.client().transaction(batch)).await?;
    left?;
    total?;
    Ok(())
}
```

Each answer of a batch can fail on its own, so each has its `?`. A script is made once and run often:

```rust
#[derive(Clone)]
struct Stock {
    redis: Redis,
    take: Script,
}

async fn open_stock(redis: Redis) -> Result<Stock> {
    let source = b"if tonumber(redis.call('GET', KEYS[1]) or 0) < 1 then return 0 end \
        redis.call('DECR', KEYS[1]) return 1";
    Ok(Stock { redis, take: script(source) })
}

impl Stock {
    async fn take(&self) -> Result<bool> {
        let request = Request::<bool>::of_script(&self.take, &[&self.redis.key("stock")], &[]);
        Ok(self.redis.traced("EVALSHA take", self.redis.client().run(request)).await?)
    }
}
```

A subscriber hears the messages of a channel, here until the application stops:

```rust
async fn listen(redis: Redis, stopping: Stopping) -> Result<()> {
    let subscriber = redis.client().subscriber();
    subscriber.subscribe(&[&redis.key("news")]).await?;
    while let Either::Second(Some(event)) = race(stopping.wait(), subscriber.next()).await {
        match event {
            SubscriberEvent::Message(message) => println!("{} bytes", message.payload.len()),
            SubscriberEvent::Resumed | SubscriberEvent::Overflowed { .. } => println!("messages were lost"),
            _ => {}
        }
    }
    Ok(())
}
```

The names come from `rattlebell__rattlevel_redis::rattlebell__redis_async` and its module `commands`, so an application
needs no other dependency.

**An `Err` says whether the command ran.** `Error::FateUnknown` is one that may have. Only a request marked by
`repeatable()` is sent a second time, so mark none that does harm twice.

## The spans

Each command writes a span to `Application::on_span`, where there is one:

- Its name is that of the command, as `traced` or `run` gets it. The start writes `PING`, and the check of the policy
  `INFO memory`. The cache writes `EVALSHA read`, `SET`, `UNLINK`, `SCAN`, and `EVALSHA count`, the locks `SET`,
  `EVALSHA extend`, and `EVALSHA unlock`, and the sessions `HGETALL`, `EVALSHA save`, `EVALSHA remove`, `EVALSHA list`,
  and `EVALSHA remove_ended`.
- Its target is `redis` and its kind that of a client. `db.system.name` is `redis`, also for Valkey, and
  `db.client.connection.pool.name` is the name of the connection.
- **It shows no key and no value.** The name of a span is a `&'static str`, and a failure holds the code of the server
  and not its text, which can repeat a value.
- `Redis` is a single service, so its spans begin traces of their own, and so do those of the stores and the locks. In a
  handler `redis.within(&tracer)`, with the `Tracer` of the request, gives the same connection with its spans below that
  of the request.

## Redis Cluster

This package talks to one server for each connection. In front of a cluster it needs a proxy that speaks for the whole
cluster as one server does. Without one, a command for a key of another node fails: `MOVED` arrives as the `code` of a
`ServerFault`. The sessions and the `clear` of a cache name several keys in one step, which a cluster takes for keys of
one slot alone. A prefix with a hash tag, such as `{shop}:`, puts all keys of the application there.

## Tests

`MemoryStore` and `MemoryLocks` of `rattlevel_app` and `MemoryRecords` of `rattlevel_auth` keep the same promises
without a server, so a test gives these to the `Cache`, the `Locks`, and the `Records`. This package has no helper of
its own for tests.

## For packages that build on this one

- **A library sends every command by `run`**, under a name that stands in the code. It takes a command of
  [`rattlebell__redis`][redis], or a script, and reads the answer as any type that is `FromReply`:

  ```rust
  pub async fn push(redis: &Redis, job: &[u8]) -> Result<u64, Error> {
      redis.run("RPUSH", Request::new(rpush(&redis.key("jobs"), &[job]))).await
  }
  ```

  The verified build refuses a library that awaits a call of `redis_async` 0.1.0 itself, `client().run` among them, as
  "The verified build" in CONTRIBUTING.md of the repository says. So `redis_connector!` writes that call into the
  program, and `run` goes there. For the same reason a pipeline, a transaction, and a subscription work in a program and
  in no library yet. A way for one of them is one more function of `RedisConnector`, which the macro writes.
- **Every key and every channel goes through `key`.** The client itself puts no prefix before either.
- **A blocking command and a transaction take a connection of the pool**, and so does a `watch`.
  `REDIS_POOL_CONNECTIONS` bounds how many of them wait at once, and one more waits for `REDIS_POOL_WAIT_MILLIS` and
  gets `Error::PoolExhausted`. So a package with many workers says how many connections it takes.
- **A subscriber has a connection of its own**, outside of the pool. `Redis::close` does not end it: it goes on until it
  is dropped.
- **What loops over either takes the service `Stopping`**, or the stop of the application waits for it. A subscriber can
  wait in a `race` with it, since a `next` that is dropped loses nothing. The stop stands first there: `race` asks its
  first future first, and behind `next` a busy channel would hide the stop. A blocking command cannot wait in one, since
  a job that it took is lost with its answer: give it a short wait, and ask `is_told` before the next one.
- A package takes a `Redis` and no name of a connection, so the application picks which one it gives.

## What an application has to know

- `RedisConfig` has a `Debug` that shows the names of the connections alone. It holds passwords, so it has no comparison
  and no hash. `ConnectionConfig` has no `Debug` either.
- `RedisFault` may hold an error of the client, which has no comparison and no hash, so it has none.
- `Redis`, `RedisStore`, `RedisLocks`, and `RedisRecords` stand for connections and are no values, so they have neither.
  Their clones are cheap and name the same connections.
- An `Err` of the stores becomes a 500, whose line in the log names the connection and the fault, and no key. Its
  extensions hold a `Retry` of [`rattlevel_app`][rattlevel_app], by which the worker of a queue decides on another try:
  `Never` where the command itself is at fault, such as one for a key of another type, and `Later` for all that can
  pass, such as a lost connection or a server that is full. `retry_of` says the same of an error of the client, for a
  command of your own:

  ```rust
  let outcome = redis.run("RPUSH", request).await;
  let length: u64 = outcome.map_err(|error| retry_of(&error).into_error(&error.to_string(), error))?;
  ```

  `Later` does not say that nothing happened: after `Error::FateUnknown` the command may have run, and after
  `Error::Separated` those of the transaction did.
- While `beasync` or a package of `rattlebell` is younger than 72 hours, bell installs it only for a project that says
  so in its own `rattlebell.json`: `"minimumReleaseAgeExclude": ["rattlebell__*", "beasync"]`.

## Not here

- No Redis Cluster, no Sentinel, and no Unix socket.
- No function for each command: the client has them.
- No queue and no broadcast, which are the work of other packages.
- No `Relay` of [`rattlevel_app`][rattlevel_app] over publish and subscribe yet. It needs a subscription, which works in
  no library so far, as "For packages that build on this one" says.

## License

Apache License 2.0, see [LICENSE](LICENSE).

[rattlevel_app]: https://rattlebell.com/packages/rattlebell__rattlevel_app
[rattlevel_auth]: https://rattlebell.com/packages/rattlebell__rattlevel_auth
[redis]: https://rattlebell.com/packages/rattlebell__redis
[redis_async]: https://rattlebell.com/packages/rattlebell__redis_async
