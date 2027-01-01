# @rattlebell/rattlevel_broadcast

The broadcasting of the web framework rattlevel: what happens on the server reaches the pages that are open in a
browser, over WebSockets. It speaks the protocol of Pusher Channels in version 7, so the published clients `pusher-js`
and `laravel-echo` work with it as they are. The server is a route of the application, or one that stands beside it.

Not affiliated with or endorsed by Pusher or Laravel.

A few public functions are total: `Channel::public`, `private`, `presence`, `parse`, `kind`, and `name`, `Member::id`,
`Payload::new`, and what reads and writes the text of a `Channel` and a `SocketId`. Every other one is partial, so a
`#[total]` caller cannot call it yet. [What is proven](#what-is-proven) says what holds inside. Under 0.x a minor
version may break the API.

## Example

```rust
use rattlebell__rattlevel_app::{
    config, sockets, Application, Env, Events, FromEnv, Listeners, ServerAddress, Service, Services,
};
use rattlebell__rattlevel_auth::{session_keys, Csrf, Records, Session, Sessions};
use rattlebell__rattlevel_broadcast::{
    broadcast, serve_sockets, sign_subscriptions, Broadcast, BroadcastApp, Broadcaster, CausingSocket, Channel,
    Channels, Payload, SocketId, SocketServer,
};
use rattlebell__rattlevel_http::{PageOrigins, Path, Result, Router, Status};

sockets!(Listening, Stream);

session_keys! {
    UserId: i64 = "user";
}

config! {
    pub struct AppConfig {
        pub address: ServerAddress,
        pub broadcast: BroadcastApp,
        pub pages: PageOrigins = "BROADCAST_ORIGINS",
    }
}

#[derive(Clone)]
struct OrderPaid {
    order: i64,
    buyer: i64,
    page: Option<SocketId>,
}

impl Broadcast for OrderPaid {
    const NAME: &'static str = "order.paid";

    fn channels(&self) -> Result<Vec<Channel>> {
        Ok(vec![Channel::private(&format!("users.{}", self.buyer))?])
    }

    fn payload(&self) -> Payload {
        Payload::new().with("order", &self.order)
    }

    fn left_out(&self) -> Option<SocketId> {
        self.page
    }
}

async fn may_hear_user(session: Session, Path(user): Path<i64>) -> Result<bool> {
    Ok(session.get(UserId) == Some(user))
}

async fn pay(
    session: Session,
    Path(order): Path<i64>,
    CausingSocket(page): CausingSocket,
    Service(events): Service<Events>,
) -> Result<Status> {
    if let Some(buyer) = session.get(UserId) {
        events.fire(OrderPaid { order, buyer, page }).await?;
    }
    Ok(Status::NO_CONTENT)
}

fn build_application(config: &AppConfig) -> std::result::Result<Application, Box<dyn std::error::Error>> {
    let channels = Channels::new(|list| {
        list.private("users.{user}", may_hear_user);
    })?;
    let router = Router::new().routes(|routes| {
        routes.group(|site| {
            site.middleware(Sessions::in_records());
            site.middleware(Csrf::new().trust(&config.pages));
            site.post("/orders/{order}/pay", pay);
            sign_subscriptions(site, &config.broadcast, &channels);
        });
        serve_sockets(routes);
    });
    let services = Services::new()
        .value(Records::in_memory())
        .single(SocketServer::new(&config.broadcast, &channels, &config.pages))
        .single(Broadcaster::over);
    Ok(Application::new(router).services(services).listeners(Listeners::new().on_or_log(broadcast::<OrderPaid>)))
}

fn main() -> std::result::Result<(), Box<dyn std::error::Error>> {
    let config = AppConfig::from_env(&Env::load()?)?;
    build_application(&config)?.run::<Listening>(config.address.socket())?;
    Ok(())
}
```

It starts with this `.env`, where the secret is one of your own:

```text
BROADCAST_APP_ID=shop
BROADCAST_APP_KEY=shop-key
BROADCAST_APP_SECRET=<at least 16 bytes, at random>
BROADCAST_ORIGINS=http://localhost:8000
```

And a page listens by `laravel-echo` over `pusher-js`:

```js
import Echo from 'laravel-echo';
import Pusher from 'pusher-js';

const echo = new Echo({
  broadcaster: 'pusher',
  Pusher,
  key: 'shop-key',
  cluster: '',
  wsHost: window.location.hostname,
  wsPort: 8000,
  wssPort: 443,
  forceTLS: window.location.protocol === 'https:',
  enabledTransports: ['ws', 'wss'],
});

echo.private(`users.${userId}`).listen('.order.paid', ({ order }) => showPaid(order));
```

`laravel-echo` puts a namespace before the name of an event unless it starts with a dot, so a page writes the `NAME` of
an event with one: `.order.paid`. By `pusher-js` alone it is `order.paid`, on the channel `private-users.7`.

## Events

A type of the application implements `Broadcast` and says all that the pages get of it:

| Part       | What it says                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------------ |
| `NAME`     | the name of the event, up to 200 bytes, which never changes while a page listens to it           |
| `channels` | where it goes, 1 to 100 channels: `Channel::public`, `Channel::private`, or `Channel::presence`  |
| `payload`  | what it tells, field by field, up to 256 KiB of JSON                                             |
| `left_out` | the connection of the page that caused it, which does not hear it: nobody, unless it says so     |
| `is_due`   | whether this one goes out at all: always, unless it says so                                      |

- **A payload holds what `with` names and nothing else.** Everybody on the channel reads all of it, so a new field of
  the type goes out only once somebody writes it there.
- It goes out as a listener. `on(broadcast::<OrderPaid>)` fails whoever fired the event when the transport fails, and
  `on_or_log(…)` writes a line into the log in its place. Both wait for the transport, which for the server within the
  application is a moment, and for one beside it a request. Who need not wait fires the event in the `Background`.
- `Broadcaster::send(&event)` does the same without a listener, and `Message::new(name, channels, payload)` with
  `Broadcaster::deliver` sends what is no event.
- `CausingSocket` reads the header `X-Socket-ID` of the request. `laravel-echo` adds it to the requests of axios,
  jQuery, and Turbo. Inertia adds it to its own once the page has said where the id comes from, by
  `socketId.resolveUsing(() => echo.socketId() ?? null)` with the `socketId` of `@inertiajs/react`, and without that
  line the page hears of its own changes. A page that asks by `fetch` writes `echo.socketId()` there itself.

## Channels

Everybody can hear a public channel, so it holds nothing personal and needs no entry. All others stand in one list, each
pattern with the function that says who may hear it:

```rust
let channels = Channels::new(|list| {
    list.private("orders.{order}", may_hear_order);
    list.presence("rooms.{room}", enter_room).allow_client_events();
})?;

async fn enter_room(
    SignedIn(customer): SignedIn<Customer>,
    Path(room): Path<String>,
    Service(rooms): Service<Rooms>,
) -> Result<Option<Member>> {
    let is_let_in = rooms.has_guest(&room, customer.id).await?;
    Ok(is_let_in.then(|| Member::new(customer.id).with("name", &customer.name)))
}
```

- **A function takes its arguments as a handler does**: the parameters of the pattern by `Path`, the services by
  `Service`, and who asks by `SignedIn` or `Identity` of `rattlevel_auth`, or from the `Session`, as in the first
  example. An `Err` of it is what the page gets, such as the 401 of `SignedIn` for a guest.
- For a private channel it gives a `bool`. For a presence channel it gives a `Member`, the id of the user and what the
  others see of them, or `None` for who may not enter. That is up to 1 KiB as JSON, nested up to 30 deep, and the
  endpoint answers more with a 500. A user with two open pages is one member.
- A pattern has a dot between its segments, and `{name}` takes one of them. It stands without the `private-` and
  `presence-` that the protocol writes before a name.
- **Its faults are faults of the start, all at once.** `Channels::new` tells a pattern that is broken, one that no name
  fits, and two that take the same name. The build of the router tells a function whose arguments nothing gives. A
  pattern without a function does not compile.
- What the list does not take is refused, so a channel that nobody thought of is heard by nobody.
- `allow_client_events` lets the pages on the channel send each other events, such as who types. The server hands them
  on as they are, with the id of the user on a presence channel. So a page takes them for what another page says, and
  what the application has to know goes by a request.

`sign_subscriptions` adds `POST /broadcasting/auth`, where a page asks for a private or a presence channel. It stands in
the group of the pages that ask, as every form of them does:

```rust
routes.group(|site| {
    site.middleware(Sessions::in_records());
    site.middleware(Csrf::new().trust(&config.pages));
    site.middleware(<Guard<Customers>>::by_session());
    sign_subscriptions(site, &config.broadcast, &channels);
});
```

- A missing `Sessions` or `Csrf` is a fault of the start, and so is a missing `Guard` where a function takes the user.
  Let the `Csrf` trust the `PageOrigins` whose pages may ask from another site.
- The answer is the signature that the protocol wants, an HMAC-SHA256 over the id of the connection, the channel, and
  the member. So it is good for this page and this channel alone, and the server compares it in constant time.

## The server within the application

`SocketServer` is the factory of the service `Sockets`, and `serve_sockets` adds its route, `GET /app/{key}`. Both are
listed once, and one without the other is a fault of the start or a server that nobody reaches.

- **The pages that may connect are a list without a default**, the `PageOrigins`, and the own site stands in it too. A
  page of another one is refused with a 403 before the connection stands, and so is one with the origin `null`. A
  program that is no browser sends no origin and passes: what protects a channel is its function.
- An application keeps this one list for the server, for its `Csrf`, and for its `Cors`.
- Everything that a client can grow has a bound, set by `limits(SocketLimits::default().connections(800))` and the like:

| Bound                   | Default                  | Past it                                                  |
| ----------------------- | ------------------------ | -------------------------------------------------------- |
| `connections`           | 512                      | closed with 4100, and the page comes back after a pause  |
| `connections_by_client` | 64                       | the same                                                 |
| `channels`              | 100 for a connection     | the subscription is refused                              |
| `members`               | 100 users in a channel   | the subscription is refused                              |
| `message_bytes`         | 16 KiB                   | closed with 1009                                         |
| `messages`              | 50 a second, 250 at once | closed with 4100                                         |
| `client_events`         | 10 a second, 10 at once  | the event is dropped, and the page hears of it, 4301     |
| `waiting_bytes`         | 1 MiB for a slow client  | closed with 1008                                         |

- Each connection takes one of the `Settings::connections` of the server of the application, which are 1024. So raise
  those before `connections`, and leave enough for the requests.
- A page that hears all channels of a message gets a frame for each of them at once. So a message whose frames are
  longer together than `waiting_bytes` is refused as `Unsupported`, and closes no page.
- Clients are told apart by `Network::of_client`. Behind a proxy that is one client unless `TrustedProxies` of
  `rattlevel_http` names the proxy, which also has to pass the upgrade on and to leave a quiet connection open for a
  minute.
- The server asks each client by a ping of the WebSocket every 30 seconds, and ends the connection of one that does not
  answer within 20 seconds or takes no byte for 30.
- At the stop of the application each connection is closed with 1001, and a page comes back to the next process by
  itself, with a new proof for each of its channels. A client that does not answer the closing handshake is cut after
  10 seconds, before the deadline of the application.

## What holds of the protocol

Held against the published `pusher-js` 8.6.0 and `laravel-echo` 2.6.3 by `scripts/drive-pusher.mjs`: a private and a
presence channel with their proofs, a refused one, client events in both directions, an event that leaves its cause out,
and a connection that comes back to a new process.

| Part                                          | Here                                                              |
| --------------------------------------------- | ----------------------------------------------------------------- |
| connecting, `activity_timeout`, ping and pong | holds, version 7 of the protocol alone                            |
| public, private, and presence channels        | holds, with who is there, who comes, and who leaves               |
| client events                                 | holds, on private and presence channels that allow them           |
| the codes of a close and of an error          | 4001, 4007, 4008, 4100, 4301, and below 4000 those of a WebSocket |
| a refused subscription                        | `pusher:subscription_error` with 401 or 403; the connection stays |
| encrypted channels, `private-encrypted-…`     | refused: the package has no such encryption                       |
| cache channels, such as `cache-…`             | refused: the server keeps no event                                |
| the count of subscriptions                    | not sent                                                          |
| the sign-in of a user, watchlists             | not there: `pusher.signin()` gets a `pusher:error`                |
| the transports over HTTP, for old browsers    | not there: name `enabledTransports: ['ws', 'wss']`                |
| webhooks, and the HTTP API as a server        | not there: the application sends by its `Broadcaster`             |

An id of a connection has 128 random bits, so it is longer than those of Pusher, and no page guesses another one.

## Several processes

A page is connected to one process, and an event can happen in another. So each message goes over a `Relay` of
[`rattlevel_app`][rattlevel_app], and every process hands to its own pages what the relay brings. `RedisRelay` of
[`rattlevel_redis`][rattlevel_redis] is one between processes:

```rust
let server = SocketServer::new(&config.broadcast, &channels, &config.pages);
let services = Services::new()
    .single(open_redis)
    .single(RedisRelay::open)
    .single(server.relay_from::<RedisRelay>())
    .single(Broadcaster::over);
```

`open_redis` stands in the README of `rattlevel_redis`.

- **The relay is a service**, here the `RedisRelay` that its factory `open` gives, so it is opened at the start
  with what it needs. One that nobody registered is a fault of the start. It belongs to the server alone, which receives
  every text of it: another part of the application that needs a relay registers one of a type of its own.
- `limits` comes before `relay_from`, which gives a `RelayedServer`, the factory of the same `Sockets`.
- **Without `relay_from` a server is for one process.** It then has a `MemoryRelay` of its own, and takes none from the
  services. A relay between processes implements the trait `Relay` alone, `publish` and `receive` over texts, and
  nothing of this package has to be known there.
- A command of the application is a process of its own. What it broadcasts reaches the pages by a relay between
  processes or by a server beside the application, and by a `MemoryRelay` nobody.
- **A presence channel knows the pages of its own process alone.** Two processes would each tell their own members.
  Until the processes tell each other who is there, an application with several of them keeps its presence channels on
  a server beside it, or sends the pages of one room to one process. The texts of the relay carry a version, so that
  this can come above the same trait. A process leaves out a text of another version, and its log tells of each one.
- What is sent while the relay of a process is down never reaches the pages of that process. The log says so once for
  each try, and the server asks the relay again after a pause of 1 to 30 seconds. A page that must not miss an event
  loads its state anew once it is connected again.

## A server beside the application

`PusherApi` sends over the HTTP API of Pusher Channels, to Pusher itself or to a server of the same protocol. The pages
connect there, and the endpoint of the application signs for it, since both hold the secret. `connector!` of
`rattlevel_app` declares what opens the connection, over the `Stream` of its `sockets!`:

```rust
connector!(Connecting, Stream);

async fn open_broadcaster(config: BroadcastApp, handle: Handle) -> Result<Broadcaster> {
    let client = Client::new(&handle, Connecting, Settings::default())?;
    Ok(Broadcaster::new(PusherApi::new(client, "https://api-eu.pusher.com", &config)?))
}
```

- `SocketServer` and `serve_sockets` are then not listed, and nothing else of the application changes. Which patterns
  allow client events is a setting of that server.
- A send has a deadline of 10 seconds for the whole. Pusher takes 10 KiB of payload, and refuses more with a 413.
- The API wants the MD5 of the body beside its signature. MD5 is broken, and no matter here: it only says that the body
  arrived whole. What proves the sender is the HMAC-SHA256 that covers it. So it is a private module, which nothing else
  can use.

## Errors and another try

`BroadcastError` says why a message did not go out, with no payload and no key in it, and `retry()` whether to send it
again, by the `Retry` of `rattlevel_app`:

| Error         | What happened                                                    | `retry()`                        |
| ------------- | ---------------------------------------------------------------- | -------------------------------- |
| `Unsupported` | the transport cannot send this message                           | `Never`                          |
| `Unreached`   | nobody was reached, so no page heard it                          | `Later`                          |
| `Unanswered`  | nobody answered, so some pages may hear it twice after a retry   | `Later`                          |
| `Refused`     | the server beside the application said no                         | what its status and headers say  |
| `Redirected`  | the server is at another origin, and some pages may have heard it | `Never`, the origin is wrong     |

`Broadcaster::send` and the listener give an `Error` whose extensions hold both, so a worker of a queue finds the
`Retry` as it does that of every other package. An `Ok` says that the message is on its way, and not that somebody heard
it: **a broadcast tells who is there now, and keeps nothing.**

## A queue, and the end of a transaction

The two halves of `send` are the seam for both. `Broadcaster::compose(&event)` gives the checked `Message`, or `None`
where the event is not due, and `deliver(&message)` sends it.

**After a commit**, by `after_commit` of `rattlevel_database`, which drops the message where the transaction is rolled
back. A message that does not hold still ends the transaction, since it is composed within:

```rust
if let Some(message) = Broadcaster::compose(&OrderPaid { order, buyer, page: None })? {
    let broadcaster = broadcaster.clone();
    database.after_commit(async move { Ok(broadcaster.deliver(&message).await?) }).await?;
}
```

**By a queue**: a `Message` serializes, and reading it back checks it again. So a job of `rattlevel_queue` can carry it
in a field, and its handler takes the `Broadcaster` as a service. `deliver` gives the bare `BroadcastError`, so the
handler puts the `Retry` into the extensions of its own error, where the worker reads it:

```rust
broadcaster.deliver(&message).await.map_err(|error| error.retry().into_error(&error.to_string(), error))?;
```

## Live props of Inertia

A page of Inertia reloads a prop when an event arrives, from version 3.11 of its client on. What the page needs is a
value, which depends on no package for views:

```rust
let listeners = live_on(&OrderPaid { order, buyer, page: None })?;
let listener = live_on_channel::<OrderPaid>(Channel::private("orders")?);
```

A `LiveListener` serializes as `{"channel":{"name":"users.7","type":"private"},"events":["order.paid"]}`, which stands
under `liveProps.<prop>.listeners` of the page object. `Payload::with_live_props` sends the new values along, so that
the page asks for nothing. Everybody on the channel reads those, so they hold what each of them may see.

## A transport of your own

A `Transport` implements one function, `send(&self, &Message)`. Each channel of the message hears it once, and the
connection of `left_out` does not. It has a deadline of its own, logs nothing, and tells by its `BroadcastError` whether
another try makes sense.

## A test without a socket

A `BroadcastRecorder` is a transport that keeps what was sent. Each question narrows the messages to those that fit:

```rust
let recorder = BroadcastRecorder::new();
let broadcaster = Broadcaster::new(recorder.clone());
…
let sent = recorder.sent().named(OrderPaid::NAME).on(&Channel::private("users.7")?);
assert_eq!(sent.messages()[0].payload().read::<i64>("order"), Some(4711));
```

`refuse` lets every later send fail with an error of your choice. For a test over a socket, `ProtocolClient` speaks the
protocol as a page does: it connects, subscribes with the proof of the endpoint, and gives each frame as a
`ServerFrame`. It is for tests alone, and the pages use the published clients.

## What an application has to know

- **A panic ends the process**, with every request and every open page in it. The functions of the channels run within a
  request, and `payload` within the one that fires the event: neither calls `unwrap` on what a request brought.
- **A signature does not end.** Who loses the right to a channel hears it until the connection ends, so an event says
  only what may be read late, and a page asks the server for the rest.
- The secret signs for every channel, so whoever has it hears and sends all. It is at least 16 bytes long, since a page
  can try secrets against its own signature as fast as it likes. `BROADCAST_APP_KEY` stands in every page and is none.
- A message goes to the pages in the order in which it reached the relay. Nothing orders what two processes send.
- The `Debug` of a `Payload`, and so of a `Message` and a `Member`, shows the names of the fields and none of their
  values. That of a `ServerFrame` and a `ChannelEvent` shows all, since a test compares them. These two have no order,
  since the `Value` of the package `json` has none.
- `BroadcastApp` holds a secret, so it has no comparison, and its `Debug` leaves the secret out. `Channels`,
  `ChannelList`, `ChannelEntry`, `Broadcaster`, `BroadcastRecorder`, `PusherApi`, `SocketServer`, `RelayedServer`,
  `Sockets`, and `ProtocolClient` hold functions, sockets, or what their clones share, so they are no values and derive
  neither.
- `rattlebell__http_client_async` and `rattlebell__websocket_async` are given on, since their types stand in the API:
  the `Client` of `PusherApi`, and the ending of a connection in `ClientFault`.

## What is proven

`bell check`, the verified build of bell, proves this, and no proof takes an axiom. Each function that it speaks of
always ends and never panics, but for `Channels::new`, of which that is not proven:

- **Who hears a private or a presence channel.** The server lets a connection in exactly where it brings the key of the
  application, a colon, and hexadecimal digits that read as the HMAC-SHA256 under the secret, as RFC 2104 and FIPS 180-4
  state it, over the id of this connection, this channel, and the data that comes along. For a presence channel that
  data also has to name a member, and that one is who enters. Every other subscription is refused as unauthorized, and a
  public channel lets everybody in.
- **A signature is good for one connection, one channel, and one member.** No two subscriptions have the same signed
  text, and none has that of a request of the HTTP API. What the endpoint signs, the server takes.
- **A channel always has a valid name.** The name on the wire reads back as the same channel, and no two channels have
  one. A name that is refused gets the first of its faults: it is empty, too long, holds another character, starts as
  another kind does, or asks for a channel that is not here.
- **Which names a pattern takes**: those with as many segments as it has, where each text is the same and no parameter
  is empty. Each parameter has a name of its own and gets the segment at its place.
- **At most one function judges a channel.** Two patterns of one kind are told as an overlap exactly where there is a
  name that both take, and no list of channels holds such two. So the order of the list decides nothing. A pattern is
  refused for its shortest name exactly where it takes the name of no channel at all.
- **An id of a connection reads back from its text**, and no two ids have one text. No other text is an id.
- **Where the limits are.** A connection is refused exactly where `connections` stand, or `connections_by_client` of its
  client, and a subscription where the connection hears `channels`, or where a new user would be one more than
  `members`. A user who is there already takes no place.
- **Who is there** is told once for each user, in the order of the ids, as the first connection of the user has them in
  the list that the server hands over.
- **Every text that a client sends is read or refused, and none makes the server panic.** It is JSON of at most 64
  levels, names an event of the protocol or one of a page, and the channel where the event needs one. The first of these
  that is missing is the fault.

`lemmas/Laws.antt` holds what follows for the proofs of a caller. Import it from
`Rattle.rattlebell__rattlevel_broadcast.specs.Lemmas.Laws`: `channel_reads_back`, `one_channel`, `id_reads_back`, and
`one_id`. The others, `one_subscription`, `no_request`, and `signs`, speak of what is private to the package and can
change with it, so they are no promise to the proofs of a caller.

What it does not show:

- **That nobody forges a signature.** That rests on HMAC-SHA256 and on a secret that nobody guesses, as does that two
  texts never have one signature. Nor does a proof speak of time, such as that of the comparison.
- That a `BroadcastApp` signs with the secret it was given, since `Secret` of `rattlevel_app` states no contract. The
  tests hold it with the signatures of the documentation.
- What the name of a parameter is made of. A pattern that is refused for one has a text in braces at that place, and no
  contract says more, since the function of `rattlevel_http` that judges it states none.
- That `Channels::new` tells its faults as an `Err`, each of them, and that it ends. It may drop a function of the
  application, and no contract says what such a drop does.
- What the functions of an application say, and that the endpoint signs for nobody whom they refuse.
- That the server counts right, that it lists the connections of a channel in the order in which they joined, and that a
  message reaches those who joined its channel and nobody else. The functions above decide over what the server hands
  them. That it joins nobody whom they did not let in, the types hold: only a judged subscription can join, and it
  carries the connection that was judged.
- What the server sends, and how the client for tests reads it.

The tests hold these, but for the first.

## Not here

- No presence across processes, see above.
- No encrypted and no cache channels, no sign-in of a user, no webhooks, and no transport over HTTP.
- No queue and no job of its own: an application writes the job for `rattlevel_queue` over the seam above.
- No client for browsers: `pusher-js` and `laravel-echo` are published and maintained.
- No way to close the connection of a user from the server, and no end of a signature.

## License

Apache License 2.0, see [LICENSE](LICENSE).

[rattlevel_app]: https://rattlebell.com/packages/rattlebell__rattlevel_app
[rattlevel_redis]: https://rattlebell.com/packages/rattlebell__rattlevel_redis
