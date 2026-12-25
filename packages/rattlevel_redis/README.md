# @rattlebell/rattlevel_redis

Redis and Valkey for the web framework rattlevel. It reads the connections of an application from its variables, opens
them at the start, and closes them at the stop. The cache, the counters, the rate limit, and the locks of
[`rattlevel_app`][rattlevel_app], the sessions of [`rattlevel_auth`][rattlevel_auth], and the jobs of
[`rattlevel_queue`][rattlevel_queue] stand there, so all processes of the application share them. A relay carries texts
between these processes, such as the events that [`rattlevel_broadcast`][rattlevel_broadcast] sends to pages. Every
other command goes by the client [`redis_async`][redis_async], which this package gives on.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet. Under 0.x a minor
version may break the API.

It speaks to Redis from 6.2 up to 8, and to Valkey from 7.2 up to 9. CI runs the oldest and the newest of each.

## Example

`bell add @rattlebell/rattlevel_redis` adds it:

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
    #[derive(Clone)]
    pub struct AppConfig {
        pub address: ServerAddress,
        pub redis: RedisConfig,
    }
}

async fn open_redis(handle: Handle, config: AppConfig, tracer: Tracer) -> Result<Redis> {
    Ok(Redis::open(&handle, Connecting, &config.redis, tracer).await?)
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
    let address = config.address.socket();
    Application::new(Router::new().routes(define_routes))
        .services(Services::new().value(config).single(open_redis).single(open_cache))
        .on_stop(Redis::close)
        .run::<Listening>(address)?;
    Ok(())
}
```

- `redis_connector!` writes what opens the connections into the program, as `connector!` of `rattlevel_app` does, and
  beside it two calls of the client, that for a request and that for a subscription, see "For packages that build on
  this one". A program that has a connector already, by `connector!` or for its database, adds the two calls to it by
  `redis_connector!(Connecting)`. One that serves nobody, such as a worker, declares the socket by `sockets!(Stream)`.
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
- **The stores take the names that start with `value:`, `tag:`, `count:`, `lock:`, `record:`, `record_of:`, and
  `{queue}:`, and the name `record_end`.** The relay takes the channels that start with `relay:`. An application and a
  package that builds on this one pick a start of their own for each other key and channel. One written as
  `redis.key("value:x")` is gone at the next `clear`.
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

So **counters, locks, sessions, and jobs belong on a server that throws out nothing**, and a cache may stand on one that
does. The policy holds for a whole server, so another database is not enough: the cache gets a further connection to a
server of its own.

## The stores whose keys have to last

The locks, the sessions, and the queue take a `LastingRedis`, a connection whose server throws out no key. A clone is
the same connection, so an application asks its server once for all of them:

```rust
async fn open_lasting(redis: Redis) -> Result<LastingRedis> {
    Ok(LastingRedis::open(redis).await?)
}
```

- **`LastingRedis::open` asks the server for its policy.** Every `maxmemory-policy` but `noeviction` is an `Err`, also
  on a server without a limit of its memory, which may get one later. A server that does not tell is an `Err` too.
- `LastingRedis::unchecked(redis)` asks nothing. It is for a server that refuses `INFO` and of which you know that it
  throws out no key.
- **What the server keeps on its disk is not asked.** One without persistence loses everything with its process, and one
  that writes snapshots loses what came after the last. With `appendonly yes` and the usual `appendfsync everysec` a
  crash of the machine loses about a second. A failover to a replica loses what the replica did not get yet.

## The locks

```rust
async fn open_locks(redis: LastingRedis, handle: Handle) -> Result<Locks> {
    Ok(Locks::new(RedisLocks::new(redis), handle))
}
```

- **A lock lives on one server.** A restart or a failover that loses it lets two hold it at once. Where that must not
  happen, have the place that is written to refuse the older of two writers.
- An `Err` of the taking can leave a lock that nobody holds. It stays until its time ends, so take a lock for a short
  time and extend it.

## The sessions

`RedisRecords` is a `RecordStore` of `rattlevel_auth`, which keeps its sessions there, and whatever else the secret of a
client opens:

```rust
async fn open_records(redis: LastingRedis) -> Result<Records> {
    Ok(Records::new(RedisRecords::new(redis)))
}

let services = Services::new().value(config).single(open_redis).single(open_lasting).single(open_records);
Application::new(router)
    .services(services)
    .every("ended records", Duration::from_secs(600), remove_ended_records)
    .on_stop(Redis::close)
```

- **Let `remove_ended_records` recur.** Redis ends no record by itself, since `rattlevel_auth` judges each end by the
  clock of its machine. Every process may do it, and each record goes once.
- A server that loses keys signs users out, and forgets which sessions a user has.
- A server that is full refuses a new session and every change of one, and still reads and removes them.
- A record is the hash `record:<id>`. `record_end` holds all ids by their end, and `record_of:<kind>:<owner>` those of
  one owner. A write changes the three in one step.
- **The keys hold the owners, and the values what the application puts into a session.** So the server is as private as
  the sessions are.

## The queue

`RedisQueue` is a `QueueStore` of `rattlevel_queue`, so everything that its README says of a job, a queue, and a worker
holds:

```rust
async fn open_queue(redis: LastingRedis) -> Result<Queue> {
    Ok(Queue::open(QueueSettings::new(RedisQueue::new(redis)).names::<AppQueues>())?)
}
```

- **A job is in the store or it is not.** Each dispatch, each claim, and each end is one step of the server, so nothing
  that dies in between leaves half of it. The end of a job starts the next one of its chain and counts in its batch
  within that step. What the server itself loses, "The stores whose keys have to last" says: its jobs, their chains, and
  the counts of their batches go with it.
- **A job that has to stand or fall with a transaction of the database needs the `DatabaseQueue`**, since Redis takes no
  part in that transaction. Over a `RedisQueue`, `queue.with(&database)` sends the job after the commit, and a process
  that ends in between loses it.
- **A dispatched job wakes a worker that waits**, at once and whatever its `look_every` is. A worker that has no free
  seat for the job leaves it to the next one.
- **The jobs that drive workflows can stand here**, while the runs themselves live in the database, by `DatabaseRuns`. A
  signal then wakes a worker as a dispatch does. A run whose job never came here, since the process ended before that,
  or whose job the server lost, stays open, and nothing drives it until `workflow:cancel` ends it. Where a run has to
  begin with a change of the database or not at all, its jobs belong there too.
- **What comes due by itself wakes nobody**: a job for later, one whose pause is over, and that of a worker that died.
  So a worker that waits still looks into its queues every `look_every` of its settings, a second unless they say more,
  and finds it then. Over a `RedisQueue` a longer `look_every` spares the server these looks, and delays no other jobs
  than these.
- **A worker that waits holds one connection of the pool.** `REDIS_POOL_CONNECTIONS` has a place for each worker of the
  process, beside what else blocks there. A worker that finds none still looks, after `look_every` at the latest, but no
  dispatch wakes it.
- Whether a job is due is judged by the clock of the worker, and a dispatch for now says so by the clock of its own
  process. So the machines keep their clocks in step. Behind a clock that is late, a job waits for the next look.
- A server that is full refuses each dispatch, and the workers still run and end what is there, and start what follows.
- One dispatch takes 64 MiB and 1,000,000 values at most, which are some 90,000 small jobs, or 200,000 that follow
  another one, and one job has 32 MiB at most, also where `QueueSettings::max_payload` allows more. A larger one is an
  `Err` that says so, and none of its jobs is there.
- **A large step holds up the others**, since the server runs one at a time. A dispatch takes it some 40 microseconds
  for each job, and `cancel_batch` some 20 for each one that waits for a later time. So dispatch 100,000 jobs in
  portions of some thousand, and those of a batch by `add_to_batch`. A chain takes the same time for each of its jobs,
  however long it is.
- All queues of one connection of `rattlevel_queue` stand behind the prefix. A second one, by
  `QueueSettings::connection`, needs a prefix or a database of its own.
- `{queue}:job:<id>` holds a job with its payload, `{queue}:next:<id>` and `{queue}:if_failed:<id>` the jobs that follow
  it with theirs, `{queue}:due:<queue>` the ids of a queue by the time they are due, and `{queue}:failed` those of the
  failed ones. `{queue}:keys` and `{queue}:key_ends` hold the unique keys, as digests, and `{queue}:wake:<queue>` wakes
  a worker. `{queue}:batch:<id>` holds the name and the counts of a batch, the names that begin with `{queue}:batch_`
  what follows it and which of its jobs wait for a later time, and `{queue}:batches_ended` when each one ended. So the
  server is as private as the jobs are.

## The relay

`RedisRelay` is a `Relay` of `rattlevel_app`, over publish and subscribe. By it an event of one process reaches the
pages that are connected to another, as "Several processes" in the README of `rattlevel_broadcast` shows:

```rust
async fn open_relay(redis: Redis) -> Result<RedisRelay> {
    Ok(RedisRelay::open(redis).await?)
}
```

- **It listens once it is open**, over a connection of its own beside those of the pool. An application whose server
  does not let it listen does not start.
- **It carries what may be missed.** The server keeps no text, so one that is published while a process has lost its
  connection never reaches that process. The relay connects anew by itself, and the next `receive` is an `Err`, which
  tells of the gap.
- At most 16 MiB of texts and 262,144 of them wait for a process that is slow, as in a `MemoryRelay`. Beyond that the
  newest are lost, which is an `Err` of `receive` too. A text that is longer than that is an `Err` of `publish`.
- **The channel is `relay:` and the number of the database**, behind the prefix. Publish and subscribe of Redis knows no
  databases, so the number keeps two applications apart that share a server by them.
- **A user of the server needs the right to the channel and to `CLIENT INFO`**, such as by `&shop:relay:*` and
  `+client|info` in its rules. Without one of them `RedisRelay::open` is an `Err`.
- The connection ends with the last clone of the relay and not with `Redis::close`, after which `publish` is an `Err`.
- The relay writes no key, so its server may be one that throws out keys, such as that of the cache.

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

- Its name is that of the command, as `traced` or `run` gets it:

  | Part                   | Names of its spans                                                                       |
  | ---------------------- | ---------------------------------------------------------------------------------------- |
  | the start              | `PING`                                                                                   |
  | `LastingRedis::open`   | `INFO memory`                                                                            |
  | the cache              | `EVALSHA read`, `SET`, `UNLINK`, `SCAN`, `EVALSHA count`                                 |
  | the locks              | `SET`, `EVALSHA extend`, `EVALSHA unlock`                                                |
  | the sessions           | `HGETALL`, `EVALSHA save`, `EVALSHA remove`, `EVALSHA list`, `EVALSHA remove_ended`      |
  | the queue, by a caller | `EVALSHA push`, `EVALSHA failed`, `EVALSHA retry`, `EVALSHA forget`, `EVALSHA wake`      |
  | the batches of a queue | `EVALSHA batch`, `EVALSHA cancel`, `EVALSHA prune`                                       |
  | the queue, by a worker | `EVALSHA claim`, `EVALSHA extend`, `EVALSHA finish`, and `BLPOP` for as long as it waits |
  | the relay              | `CLIENT INFO`, `SUBSCRIBE`, `PUBLISH`                                                    |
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
one slot alone. A prefix with a hash tag, such as `{shop}:`, puts all keys of the application there. The keys of the
queue have one slot in any case, by the hash tag `{queue}` in their names, unless the prefix holds an empty `{}`.

## Tests

`MemoryStore`, `MemoryLocks`, and `MemoryRelay` of `rattlevel_app`, `MemoryRecords` of `rattlevel_auth`, and
`MemoryQueue` of `rattlevel_queue` keep the same promises without a server, so a test gives these to the `Cache`, the
`Locks`, the pages, the `Records`, and the `Queue`. This package has no helper of its own for tests.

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
  program, and `run` goes there. For the same reason a pipeline and a transaction work in a program and in no library
  yet. A script does in one step what either does. A way for one of them is one more function of `RedisConnector`, which
  the macro writes.
- **A library listens by `subscribe`**, for a subscriber of the client, whose `next` it awaits itself:

  ```rust
  pub async fn hear_news(redis: &Redis) -> Result<Option<Vec<u8>>, Error> {
      let subscriber = redis.client().subscriber();
      redis.subscribe(&subscriber, &[&redis.key("news")]).await?;
      while let Some(event) = subscriber.next().await {
          if let SubscriberEvent::Message(message) = event {
              return Ok(Some(message.payload));
          }
      }
      Ok(None)
  }
  ```

- **Every key and every channel goes through `key`.** The client itself puts no prefix before either.
- **A blocking command and a transaction take a connection of the pool**, and so does a `watch`.
  `REDIS_POOL_CONNECTIONS` bounds how many of them wait at once, and one more waits for `REDIS_POOL_WAIT_MILLIS` and
  gets `Error::PoolExhausted`. So a package with many workers says how many connections it takes.
- **A subscriber has a connection of its own**, outside of the pool. `Redis::close` does not end it: it goes on until it
  is dropped.
- **What loops over either takes the service `Stopping`**, or the stop of the application waits for it. A subscriber can
  wait in a `race` with it, since a `next` that is dropped loses nothing. The stop stands first there: `race` asks its
  first future first, and behind `next` a busy channel would hide the stop.
- **A blocking command that takes work cannot wait in a `race`**, since what it took is lost with its answer: give it a
  short wait, and ask `is_told` before the next one. One that takes a mere hint can, as the worker of a queue does: it
  looks for the job itself after each wait. One that is dropped ends its connection, and the pool opens another.
- A step that touches several keys is a script whose keys share a hash tag, as those of the queue do.
- A package takes a `Redis` and no name of a connection, so the application picks which one it gives.

## What an application has to know

- `RedisConfig` has a `Debug` that shows the names of the connections alone. It holds passwords, so it has no comparison
  and no hash. `ConnectionConfig` has no `Debug` either.
- `RedisFault` may hold an error of the client, which has no comparison and no hash, so it has none.
- `Redis`, `LastingRedis`, the stores, and `RedisRelay` stand for connections and are no values, so they have neither.
  Their clones are cheap and name the same connections.
- An `Err` of the stores and of the relay becomes a 500, whose line in the log names the connection and the fault, and
  no key. Its extensions hold a `Retry` of [`rattlevel_app`][rattlevel_app], by which the worker of a queue decides on
  another try: `Never` where the command itself is at fault, such as one for a key of another type, and `Later` for all
  that can pass, such as a lost connection or a server that is full. Redis 6.2 has one code for every error of a script,
  so there each of these reads as `Later`. `retry_of` says the same of an error of the client, for a command of your
  own:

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
- No pipeline and no transaction in a library yet, as "For packages that build on this one" says.
- No wake-up for a job at the time it comes due, and no list of the members of a presence channel between processes.
- No store for the runs of the workflows of `rattlevel_queue`. They belong into the database, also where the jobs that
  drive them stand in a `RedisQueue`.

## License

Apache License 2.0, see [LICENSE](LICENSE).

[rattlevel_app]: https://rattlebell.com/packages/rattlebell__rattlevel_app
[rattlevel_auth]: https://rattlebell.com/packages/rattlebell__rattlevel_auth
[rattlevel_broadcast]: https://rattlebell.com/packages/rattlebell__rattlevel_broadcast
[rattlevel_queue]: https://rattlebell.com/packages/rattlebell__rattlevel_queue
[redis]: https://rattlebell.com/packages/rattlebell__redis
[redis_async]: https://rattlebell.com/packages/rattlebell__redis_async
