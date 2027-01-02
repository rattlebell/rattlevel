# @rattlebell/rattlevel_auth

Who a request comes from, what its user may do, and what stays between two of them, for the web framework rattlevel:
sessions, protection against forged forms, the sign in of users and of programs, their rights, the hashing of passwords,
and encryption under a key of the application. It builds on [`rattlevel_app`][rattlevel_app], whose services it takes.

All of its public functions are partial, so a `#[total]` caller cannot call them yet, but for `UnixMillis::new`,
`UnixMillis::as_u64`, `AppKeys::new`, `AppKeys::with_retired`, `AppKeys::url_signer`, `AppKeys::decrypt`,
`Decrypted::value`, `Decrypted::into_value`, `Decrypted::is_by_current_key`, those of `RecordKind` and `Owner`, and the
`parse` of these two and of `RecordId`. [What is proven](#what-is-proven) says what holds inside. Under 0.x a minor
version may break the API.

## Example

```rust
use std::time::Duration;

use rattlebell__rattlevel_app::{sockets, Application, Services};
use rattlebell__rattlevel_auth::{remove_ended_records, session_keys, Csrf, CsrfToken, Records, Session, Sessions};
use rattlebell__rattlevel_http::{Form, Html, Redirect, Result, Router, Routes};
use rattlebell__serialize::Deserialize;

sockets!(Listening, Stream);

session_keys! {
    /// What the visitor wrote down.
    Notes: Vec<String> = "notes";
}

#[derive(Deserialize)]
struct NewNote {
    text: String,
}

async fn show_notes(session: Session, token: CsrfToken) -> Html<String> {
    let count = session.get(Notes).unwrap_or_default().len();
    Html(format!(
        "<p>{} notes</p><form method=post><input type=hidden name=_token value={}><input name=text></form>",
        count, token
    ))
}

async fn add_note(session: Session, Form(note): Form<NewNote>) -> Result<Redirect> {
    session.update(Notes, move |notes| [notes.unwrap_or_default(), vec![note.text.clone()]].concat())?;
    Ok(Redirect::to("/")?)
}

fn define_routes(routes: &mut Routes) {
    routes.middleware(Sessions::in_records()).middleware(Csrf::new());
    routes.get("/", show_notes);
    routes.post("/", add_note);
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    Application::new(Router::new().routes(define_routes))
        .services(Services::new().value(Records::in_memory()))
        .every("ended records", Duration::from_secs(600), remove_ended_records)
        .run::<Listening>("127.0.0.1:8000".parse()?)?;
    Ok(())
}
```

`Sessions` stands before what needs a session, `Csrf` and each handler with a `Session` among it. Where it does not, or
where a service it needs is missing, the application does not start.

## The key of the application

`AppKeys` holds the key by which an application encrypts and signs. It reads `APP_KEY` from the environment, as a field
of a `config!`, and is a service:

```rust
config! {
    struct AppConfig {
        keys: AppKeys,
    }
}

let services = Services::new().value(config.keys.clone());
```

A key is 32 random bytes as 43 characters. The command `make-key` makes one. The configuration cannot be read without a
key, so `run_alone` of `rattlevel_app` runs the command before that:

```rust
fn build_application(config: &AppConfig) -> Application {
    Application::new(router).services(services).commands(rattlevel_auth::commands())
}

fn main() -> Result<ExitCode, Box<dyn Error>> {
    if let Some(code) = rattlevel_auth::commands().run_alone() {
        return Ok(code);
    }
    let config = AppConfig::from_env(&Env::load()?)?;
    Ok(build_application(&config).main::<Listening>(config.address.socket()))
}
```

It writes the line `APP_KEY=…` to the standard output and nothing else. Put it into the `.env` as a line of its own:
`make-key >> .env` does so where the file ends with a line break, and else joins the key to its last line. A program
that makes a key itself calls `AppKey::generate`, whose `KeyDrawFault` goes up by `?`.

To change it, put the new one into `APP_KEY` and the old one into `APP_PREVIOUS_KEYS`, a list with commas. What the old
one wrote is still read, and nobody is signed out. `Decrypted::is_by_current_key` says which stored texts to encrypt
anew before the old one leaves the list. Each use has a key of its own, derived from this one, so no text of one opens
or proves anything in another.

| Method                           | What it gives                                                         |
| -------------------------------- | --------------------------------------------------------------------- |
| `encrypt`, `decrypt`             | bytes as a text that nobody reads or changes, for a column or a URL   |
| `encrypt_value`, `decrypt_value` | the same for a type, as its JSON                                      |
| `url_signer`                     | the `UrlSigner` of `rattlevel_http`, for links with an end            |
| `ProtectedCookie::encrypted`     | a cookie with a typed value that the client neither reads nor changes |
| `ProtectedCookie::signed`        | one that it reads and does not change                                 |

Each text is bound to a purpose, such as `"tax number"`, and each cookie to its name, so nobody can put one in the place
of another. The cipher is ChaCha20-Poly1305, with a key and a nonce of their own for each text.

`CookiePolicy` says whom a browser gives a cookie. The default gives it to the own host over HTTPS alone, under the
prefix `__Host-`. A browser takes `http://localhost` for secure too; for another address without TLS there is
`CookiePolicy::for_plain_http`. `CookiePolicy::in_environment` takes that one on the machine of a developer, where
`APP_ENV` is `local`, and the default everywhere else.

## Sessions

`session_keys!` names each value and its type, so a wrong type does not compile and a wrong name neither. `get`, `put`,
`put_for`, `take`, `forget`, and `update` change them, `renew` gives the session a new id, and `end` ends it.

|                              | `Sessions::in_records()` | `Sessions::in_cookie()`                    |
| ---------------------------- | ------------------------ | ------------------------------------------ |
| Needs the service            | `Records`                | `AppKeys`                                  |
| The cookie holds             | a random id              | the whole session, encrypted               |
| Bound of the values          | 64 KiB of JSON           | 2 KiB of JSON                              |
| Two requests at once         | both count, as below     | the last response wins with all its values |
| A stolen copy after an `end` | is worth nothing         | is good until its end                      |

- **A visitor has a session once something is put into it.** One who only looks gets no cookie and takes no place.
- **It ends** after two hours without a request, after seven days in any case, or by `end`. `idle_time` and `lifetime`
  set other times. A use moves the end at most once in a tenth of the idle time, so that not each request writes.
- **The id is a secret.** It is 32 random bytes, it stands in no log, and the store has its SHA-256 alone. An id that
  the server did not give is not taken.
- **Nothing is written before the response is made**, and then everything at once, also where the response is an error.
  A handler that hands its `Session` to a task gets `SessionFault::Closed` from a change after that.
- **No shared cache keeps the page of a visitor.** A response that sets any cookie, or says nothing of caches, gets
  `cache-control: private, no-cache`. One that names `private` or `no-store` before the first quotation mark of its
  `cache-control` keeps its own, and one with such a mark that does not gets `private, no-store`.
- **No cookie goes with an answer that takes the connection over**, such as that to a WebSocket. Its handler reads the
  session and knows its user. But a new id or a sign in there never reaches the browser, and neither does a value of a
  session that stands in a cookie.

### Two requests at once

A browser sends several requests of one session at once. In the records each write names the version it replaces, so a
request learns that another one wrote first. Its changes then run again on what that one left:

- Changes of two different values both stand.
- `update` runs its function again on the newer value, so a count counts both. Use it wherever the new value depends on
  the old one.
- Of two `put`s of one value the later response wins, and the log warns with the name of the value.
- A session that ended or got a new id in the meantime takes no change any more, and the log warns.
- An `end` ends the session, also where another request gives it a new id at the same time.
- Of two sign ins each begins a session, since both rest on a proof and the browser goes on with either. The second one
  takes along the values that the session has by then where the user is the same, as after a double click on the
  button. Where the session is somebody else's by then, or has ended, it begins without them.
- A sign in beside a `renew` of the guest takes along the values that the guest had when the sign in came, and none that
  another request put there since then, be it before the new id or after it.
- After eight tries the request gets a 503.

A session that gets a new id is written under it before the record of the old one goes. So where the store fails in
between, the visitor still has the old one.

A browser may have sent more requests with the old id before it learns the new one. For a minute the server knows such
a request, and treats it as that of a guest: it sees no value of the session, since the new id is there to shake off
whoever knew the old one, its changes are lost with a warning in the log, and it sets no cookie, so the browser keeps
the new one. It can do two things. An `end` ends the session under its new id, and a sign in begins a session of its
own, as the second of two at once does.

### What waits for the next page

A form ends in a redirect, and the page behind it says how it went. `Session::flash` leaves a value for that page, and
`Sessions` leaves by itself what was wrong with a form and what the visitor had filled in:

```rust
async fn store(session: Session, Valid(note): Valid<NewNote>) -> Result<Redirect> {
    session.update(Notes, move |notes| [notes.unwrap_or_default(), vec![note.text.clone()]].concat())?;
    session.flash("status", &"Saved.")?;
    Ok(Redirect::to("/notes")?)
}

async fn show_form(errors: FieldErrors, flash: Flash) -> Result<Html<String>> {
    write_form(flash.get("status"), errors.first("text"), flash.get("old_input"))
}
```

- **A form that is refused leads back to its page**, by a 303 to the `Referer` where that is a page of this site. This
  goes for each response with `InputErrors` in its extensions: that of `Valid`, that of a handler which found a fault
  itself, and that of `SignInFailure`. The page takes the texts as `FieldErrors`, and the old input under `old_input` in
  its `Flash`, a map from the path of a field to its text.
- **The answer stays as it is**, such as a 422 with the faults, for a client that likes anything else as well as a page,
  without such a `Referer`, for a page whose own address is refused, where the session has no room for the errors, and
  where it goes on without this request, as after a `renew` at the same time. Where the errors fit without the old
  input, that is left out.
- **It waits for one page.** After a redirect to a path of this site it is for that page and no other, however the
  browser spells it, so that a request which the browser sends at the same time takes nothing away. After any other
  answer it is for the next page. A page is the answer to a `GET` of a client that likes HTML best.
- **It is shown once.** A page that answers with a further redirect has shown nothing, so what waited for it goes on to
  the next one.
- **What several requests leave for one page adds up.** A value takes the place of the one of its name, and the last
  form that of the one before.
- **It is over five minutes after the answer that left it**, and with the session. What is flashed after an `end`
  belongs to the next session.
- **It takes at most half of the session**, so that a form nobody comes back to leaves room for the values of the
  application, and less where these take more than the other half. Where there is no room for all of it, what came
  first goes. Flash data that have no room by themselves are dropped, and the log warns. The same holds where another
  request took the room in the meantime: the other changes of the request stay, and a form that is refused gets its
  answer in place of the redirect where its errors have no room any more.

`Sessions` can stand around a middleware that makes another answer of a redirect, such as `HandleInertia` of
`rattlevel_view`, or behind it. Where it stands around one, it learns the target from the `Redirect` in the extensions
of the response. A middleware that lets the browser load a page anew by an answer of its own puts a `Redirect` to that
page there, or what waited for the page is gone. Behind `HandleInertia` what waited for a page of HTML that the client
of Inertia cannot show is kept for the browser, which loads that page itself.

The old input stands in the session for so long, so wrap a field that nobody may read there in `Secret`, as
`rattlevel_http` says.

### Two kinds of visitors

Customers and staff take one `Sessions` each, on a group of routes of their own and under two names of the cookie:
`Sessions::in_records().cookie_name("staff")`. A route has one session, and a session has one user.

## Users

An application says who its users are and where they stand. For users in a table the macro `users!` of
[`rattlevel_database`][rattlevel_database] does, over a model:

```rust
#[derive(Clone, Model)]
#[database(table = "customers")]
pub struct Customer {
    #[database(key)]
    pub id: i64,
    pub mail: String,
    pub password_hash: Option<String>,
    pub stamp: String,
}

users! { pub struct Customers of Customer by mail; }

let services = services.value(databases).single(Customers::open);
```

This package itself knows no table. For users who stand anywhere else an application writes the two traits by hand,
which `users!` writes there:

```rust
#[derive(Clone)]
struct Customer {
    id: u64,
    mail: String,
    credentials: Credentials,
}

impl Account for Customer {
    const NAME: &'static str = "customers";

    fn id(&self) -> String {
        self.id.to_string()
    }

    fn credentials(&self) -> Credentials {
        self.credentials.clone()
    }
}

/// The service that finds them, such as a struct with the client of another server.
impl Users for Customers {
    type User = Customer;

    async fn find(&self, id: &str) -> Result<Option<Customer>> { … }

    async fn find_by_name(&self, name: &str) -> Result<Option<Customer>> { … }

    async fn replace_credentials(&self, id: &str, old: &Credentials, new: &Credentials) -> Result<bool> { … }
}
```

`replace_credentials` writes in one step of the store, and only where the old ones still stand.

What finds or changes users names the service, such as `Guard<Customers>` and `Auth<Customers>`, and what is about one
of them names its type, such as `SignedIn<Customer>` and `ApiTokens<Customer>`.

`Credentials` are two columns of text beside a user: the `PasswordHash`, where there is one, and the **stamp**, a
random text that `Credentials::begin` draws for a new user. `Passwords::hash` makes the hash,
`Credentials::stored_hash` gives it as the text of its column, and `PasswordHash::from_stored` reads that back:

```rust
let credentials = Credentials::begin(Some(passwords.hash(&form.password).await?))?;
let row = [
    Customer::mail().set(sign_in_name(&form.mail)),
    Customer::password_hash().set(credentials.stored_hash()),
    Customer::stamp().set(credentials.stamp().as_str()),
];
let customer = Customer::create(&database, row).await?;
```

Everything that rests on a user holds the stamp of the moment it was made in, and is worth nothing once the user has
another one. So one write ends all of it at once, in every process and in a session that no store holds:

- `Auth::change_password`, `Auth::sign_out_others`, `PasswordResets::reset`, and the theft of a cookie that `remember`
  set give a new stamp. That ends every other session, every remembered browser, and every token for a new password.
- `Auth::sign_out` ends this session alone, and what this browser is remembered by.
- A new hash of the same password, as the parameters rise, keeps the stamp and ends nothing.
- `ApiTokens::revoke_all` ends the tokens of programs, which nothing above does.

A user whom `find` does not give any more is signed out too, so an application that blocks somebody leaves them out
there.

A request whose session rests on another stamp goes on as that of a guest, with none of the values. It leaves the record
of the session and the cookie of the browser as they are, since another request of the same browser may be the one that
changes the password, and is about to write both.

**A name has one form, which `sign_in_name` gives**: in small letters, and without the blanks around it. The store holds
that form, so whoever writes a name writes it by this function, as above, or nobody finds that user again.
`Auth::attempt` counts the tries for a name by it, and hands `find_by_name` the name as the client sent it, which looks
it up by the same form, as `users!` does. Where a lookup by hand finds one user by names that differ in more than that,
such as with and without the dots of a mail address or an accent, hand `attempt` the one form of them, or each spelling
has tries of its own.

## The sign in

```rust
let services = Services::new()
    .value(Records::in_memory())
    .value(config.keys.clone())
    .value(databases)
    .single(Customers::open)
    .single(Passwords::start)
    .single(RateLimiter::in_memory);

routes.middleware(Sessions::in_records()).middleware(Csrf::new()).middleware(<Guard<Customers>>::by_session());

async fn sign_in(auth: Auth<Customers>, Form(form): Form<SignInForm>) -> Result<Redirect> {
    auth.attempt(&form.mail, &form.password).await?;
    if form.stay {
        auth.remember().await?;
    }
    auth.intended_or("/orders")
}

async fn show_orders(SignedIn(customer): SignedIn<Customer>) -> Result<Html<String>> { … }
```

`Guard` finds out who sends a request, and a handler takes that as an argument:

| Argument                     | What it gives                                                             |
| ---------------------------- | ------------------------------------------------------------------------- |
| `SignedIn<Customer>`         | the user; a guest gets a 401                                              |
| `Result<SignedIn<Customer>>` | the user, or an `Err` for a guest, for a page that has something for both |
| `Identity`                   | whether it is a guest, whose request it is, by which way, and what it may |
| `Auth<Customers>`            | the actions: sign in and out, `remember`, a new password, and `confirm`   |

Where a route has both, `Csrf` stands before the `Guard`, or the application does not start: the guard may sign in a
remembered browser and change its cookie, which a forged form must not bring about. A route with a guard by the session
and no `Csrf` does start, so put it there yourself, or let the route ask for it by `Unforged`: nothing else asks where a
form comes from.

- **`attempt` tells nobody who has an account.** A name that nobody has takes the time of a wrong password and fails
  alike. `?` makes the failure a 422 or a 429, and leads a browser back to the form, whose `FieldErrors` have the text
  under an empty path. `beside` puts it beside a field, and a handler that keeps the name in the form matches on
  `SignInFailure`, both as below.
- **Tries are bounded** by the `RateLimiter` of `rattlevel_app`: 5 a minute for a name from one address, 60 a minute
  from an address, and 100 an hour for a name from everywhere. Every try counts, a right one and one that the server
  fails to judge among them, and the right password ends the first of the three alone. Whoever spends the 100 of
  somebody else keeps them from a sign in by the password for as long as it goes on, but not from a browser that is
  signed in or remembered, and `Auth::sign_in` after a reset asks no limit. The store of the limiter has a name only as
  `AppKeys` seals it, since it may be a mail address.
- **Each sign in, sign out, and proof gives the session a new id.** The values of a guest stay with the user who signs
  in, and those of another user go.
- **`remember`** lets a browser come back after its session has ended, for 30 days from the call and from each time that
  it comes back. Its cookie holds a token that changes as it is used, at most once a minute. A token that comes back
  more than a minute after its change was copied: the user is signed out everywhere, and the log warns. That also
  happens to a browser which never got the answer with the new token and comes back later than that. A browser that
  comes back has proven nothing yet, so `confirmed_or_to` asks it for the password. A request that offers to speak
  another protocol, as a WebSocket begins, has the user for itself alone: it leaves the session as it is, and changes
  the token only where the answer is no 101.
- What an action does shows in `SignedIn` and `Identity` from the next request on. Where a handler begins an action
  while another one runs, as by a `join` of both, it waits for that one.

`beside` puts the text of the failure beside a field of the form, in the `FieldErrors` of the page and in the JSON of
any other client. The status stays, and so does `retry-after`:

```rust
auth.attempt(&form.mail, &form.password).await.map_err(|failure| failure.beside("mail"))?;
```

A form that has a text of its own there, and still has the name:

```rust
let tried = auth.attempt(&form.mail, &form.password).await;
if let Err(SignInFailure::Refused) = &tried {
    let kind = FaultKind::new("sign_in", "The mail or the password is wrong.");
    let errors = InputErrors::of_field("mail", kind);
    return Err(errors.with_old_input(vec![("mail".to_string(), form.mail)]).into_error());
}
tried.map_err(|failure| failure.beside("mail"))?;
```

Two kinds of users, such as customers and staff, are two types with `Account`, each with its `Users`, a `Guard`, and
best with `Sessions` of its own, as above. A route has one guard.

A sign in by a passkey or by another site ends in `Auth::sign_in(&user)`, and a proof by one in `Auth::confirm`. A user
who has no password has `Credentials` without a hash.

## Programs

`ApiTokens` makes the bearer tokens by which a program acts for a user, each with a name, an end, and its `Abilities`,
such as `orders:read`. `Guard::by_token` takes them, and `Guard::by_session_or_token` both a browser and a program: a
request with a token is judged by that alone, and a bad one is a 401 and never a guest. The text of a token is shown
once, since the store has its hash. `list` and `revoke` are for the page where a user sees them.

## Links in a mail

`PasswordResets` makes the token for a new password, which is good for an hour and once. `OneTimeTokens` makes one for
any other purpose. A purpose says what of the user the token rests on, so that a link to a new address is worth nothing
once the address is another one, and what it carries for whoever redeems it:

```rust
struct AddressChange;

impl OneTimePurpose for AddressChange {
    type Users = Customers;
    type Carried = String;

    const NAME: &'static str = "address_change";

    fn state(customer: &Customer) -> String {
        customer.mail.clone()
    }
}

async fn change_address(Path(token): Path<String>, changes: OneTimeTokens<AddressChange>) -> Result<Redirect> {
    let Some((customer, mail)) = changes.redeem(&token).await? else {
        return Err(Error::new(Status::NOT_FOUND, "The link is not good any more."));
    };
    …
}
```

A purpose that says all by its name and its user, such as the check of the address somebody has, carries `Nothing`. What
a token carries stands in the store as it is, and of the state a hash alone.

The mail itself is the part of the application. Answer a request for a new password alike whether somebody has the
address or not, and bound how often it is asked.

A job has no request to take the two out of, so it makes them by `new` from the services. What it issues, a handler
takes:

```rust
async fn ask_reset(Service(queue): Service<Queue>, Form(form): Form<AskReset>) -> Result<Redirect> {
    queue.dispatch(SendReset { mail: form.mail }).await?;
    Ok(Redirect::to("/reset/sent")?)
}

async fn send_reset(
    job: SendReset,
    customers: Customers,
    records: Records,
    passwords: Passwords,
    mailer: Mailer,
) -> Result<()> {
    let Some(customer) = customers.find_by_name(&job.mail).await? else {
        return Ok(());
    };
    let token = PasswordResets::new(customers, records, passwords)?.issue(&customer).await?;
    mailer.send(&ResetMail { customer, token }).await?;
    Ok(())
}
```

- **The token stands in no queue**, since the job draws it when it runs. The answer comes before anybody looks for the
  address, so its time does not say either who has an account.
- Another attempt at the job draws another token, and the one before stays good until the first of them is used.
- `new` holds the names of a purpose and of its users to what the start asks of a route, and gives an `Err` for one that
  is malformed or that of the resets. No start sees a purpose that a job alone uses, so let a test make its tokens.
- A worker in a process of its own needs `Records` in a store that both processes share.

## Rights

A gate is a function that gives an `Access`: `allow`, `deny` with a reason that the client reads and a 403, or `hide`
with the 404 of a path that does not exist. A `Policy` keeps all gates over one type in one place, as a `match` over its
actions:

```rust
impl Policy<Customer> for Order {
    type Action = OrderAction;

    fn judge(&self, customer: &Customer, action: OrderAction) -> Access {
        match action {
            _ if self.customer != customer.id => Access::hide(),
            OrderAction::Read => Access::allow(),
            OrderAction::Cancel if self.is_sent => Access::deny("The order is on its way already."),
            OrderAction::Cancel => Access::allow(),
        }
    }
}

order.authorize(&customer, OrderAction::Cancel)?;
```

`Authorize` asks before a route. Its gate is an async function with the arguments of a handler, and four are here:

| `Authorize`                   | Lets through                            | Anybody else                             |
| ----------------------------- | --------------------------------------- | ---------------------------------------- |
| `by(gate)`                    | whom the gate allows                    | gets what the gate answers               |
| `signed_in_or_to("/sign-in")` | a user                                  | goes there, and back by `intended_or`    |
| `guest_or_to("/")`            | a guest                                 | goes there                               |
| `confirmed_or_to("/confirm")` | a user with a proof from the last hour  | goes there, and back; a guest gets a 401 |
| `able_to("orders:read")`      | a token with the ability, and a session | gets a 403, and a guest a 401            |

A client that wants JSON gets the 401 or the 403 in place of a redirect. A redirect stays on the own site: a path that
leads to another one is a fault of the start, and only the path of a `GET` is kept, for half an hour.

## The records

`Records` is the one place where the server keeps what a secret of a client opens: the sessions, the remembered
browsers, the tokens of programs, and those in a mail. So an application needs one table for all of them. A guard and
`Auth` need it also where the session stands in a cookie.

`Records::in_memory()` is for a program that runs as one process and may forget them: it holds at most 64 MiB, and where
that is full, guests lose their session for a new one, and nobody who is signed in does.

Any other place is a `RecordStore`, a trait with the five functions `find`, `save`, `remove`, `list`, and
`remove_ended`. Each gives a `StoreFuture` of `rattlevel_app`, as those of a `CacheStore` do. It keeps a `Record`,
whose fields are public, so it reads each one and makes the record from them again:

| Field     | What it is                                                                   |
| --------- | ---------------------------------------------------------------------------- |
| `id`      | the SHA-256 of the kind and the secret, 64 hexadecimal digits by `to_string` |
| `kind`    | what it is for, such as `session`, at most 32 bytes of ASCII                 |
| `owner`   | whose it is, such as `users:7`, at most 255 bytes, or nobody's               |
| `version` | 1 for a new one, and one more with each write, a number of 64 bits           |
| `ends_at` | the end, a `UnixMillis`: the milliseconds since 1970, a number of 64 bits    |
| `data`    | a text of JSON, at most 256 KiB                                              |

In a table the `id` is the primary key, `list` asks for an index over the owner and the kind, and `remove_ended` for one
over `ends_at`. More data than that is an `Err` and is not written, such as a token with a name that somebody sent
without an end, so a store can say how much it reads at once.

`save` writes a version only in the place of the one before it, in one step of the database such as
`UPDATE … WHERE id = … AND version = …`, and says by a `bool` whether it did. All that is promised above rests on this.
The data holds what the application puts into a session, so a store is as private as the session is.

Let `remove_ended_records` recur as in the example, since nothing else removes what is over.

## Forged forms

A page of another site can send a form to yours, and the browser adds the cookies of your visitor. `Csrf` refuses it, by
what the browser says of the page:

1. `sec-fetch-site`, which every browser sends since 2023. The own site passes. A subdomain is another site.
2. Without it `origin`, compared with the host of the request.
3. With neither a token, which `CsrfToken` gives a page: in the field `_token` of a form or the header `x-csrf-token`.

`Csrf::trust` takes the `PageOrigins` of `rattlevel_http` whose pages may send too, and `Csrf::except` a path that no
browser calls, such as a webhook. `Csrf::with_cookie` gives an old browser the token in the cookie `XSRF-TOKEN`, which
Inertia and axios send back. A request with a bearer token passes, since no browser adds one by itself, and gets no such
cookie, as one to an excepted path does not.

A route that must not stand without `Csrf` takes `Unforged` as an argument, and a middleware asks by `Unforged::check`.
Where no `Csrf` stands before it, the application does not start.

`GET`, `HEAD`, `OPTIONS`, and `TRACE` pass always, so a handler of them changes nothing. Behind a proxy name it by
`TrustedProxies` of `rattlevel_http`, and name your hosts by `TrustedHosts`, since step 2 rests on both.

## Passwords

```rust
let services = Services::new().single(Passwords::start);

let hash = passwords.hash(&password).await?;
match passwords.verify(&password, &hash).await? {
    PasswordCheck::Right => {}
    PasswordCheck::Outdated => { /* right, and time for a new hash */ }
    PasswordCheck::Wrong => { /* another one */ }
}
```

- The hash is Argon2id with 19 MiB and 2 passes, as OWASP recommends. `Passwords::with_params` raises both. A hash from
  before stays good and says `Outdated`, so that the application stores a new one at the next sign in.
- A stored hash may ask for 128 MiB and 10 passes at most, or for what the service itself uses, so that nobody who can
  write one takes the machine down. One above that is an error and not a wrong password. Whoever lowers the parameters
  from above that admits the older hashes by `Passwords::with_limits`.
- Hashing takes tens of milliseconds by its design. It runs beside the threads that serve, as many at once as the
  machine has processors. A hundred more wait, and whoever comes past that gets a 503.
- `verify_unknown` takes the time of a check where there is no hash. Call it for a name that nobody has, or the time of
  the answer says which names there are. An older hash takes the time of its own parameters until it is made anew.
- A password of more than 1024 bytes is refused.

## What an application has to know

- **A panic ends the process**, as `rattlevel_http` says. A function that `update` takes is no exception.
- **A function that `update` takes makes the value and changes nothing.** Where it changes that value through the session
  each time it runs, the update gives up with a `SessionFault::Unsettled`.
- Every end is judged by the clock of the machine. A machine whose clock cannot be read answers with a 500 rather than
  taking something for valid.
- A `ProtectedCookie` is good for whoever has it until its end, any number of times. What must end earlier belongs into
  a session.
- The names of session values that begin with an underscore belong to the package.
- `AppKey`, `AppKeys`, `Credentials`, `CsrfToken`, `Decrypted`, `MemoryRecords`, `NewApiToken`, `PasswordHash`,
  `Passwords`, `ProtectedCookie`, `Records`, and `Session` hold secrets or shared state, so they have neither a `Debug`
  nor a comparison. Nor have the arguments of a handler that hold these, such as `Auth`, and the middleware.
  `SignInFailure` has a `Debug` alone, since it holds an `Error`. The `Debug` of a `Record` leaves out its owner and its
  data.

## What is proven

`bell check`, the verified build of bell, proves this, and no proof takes an axiom. Each function that it speaks of
always ends and never panics:

- **What waits for a page leaves this site for no other.** A text names a page only where a browser that reads it by the
  URL standard stays on the origin of the page it stands on, whatever the scheme of that one is, and so does the text
  that is kept for the page. This holds for every text, with `//host`, a `\`, control characters, and percent escapes
  among them.
- **Two texts wait for the same page exactly where their paths and queries are the same** once the dot segments are
  resolved, the escapes of letters, digits, and `-._~` are undone, all others are in upper case, and each byte that a
  browser may escape has its escape, such as the `'` and a `%` that begins none. A fragment counts for nothing.
- **Which page follows an answer**, from its status, its target, the page of the request, and whether the client loads
  that page anew.
- **A remembered browser has one good token at a time.** A change makes the next token the good one. For a minute the
  one before it still leads to that one, and after that it counts as stolen, as does every token that is neither of the
  two, at every time.
- **What stands in a record in the place of a secret** is the SHA-256 of a remember token, and an HMAC-SHA-256 of the
  state of the user under a token that is good once, as FIPS 180-4 and RFC 2104 state these. The text of a secret has 43
  characters and gives its bytes back, and no other text reads as one.
- **A record is named by its kind and its secret alone.** Its id is the SHA-256 of the kind, a colon, and the secret,
  and no two pairs of these are hashed as one text. So a token of one kind names no record of another, unless two texts
  have one SHA-256.
- **A `RecordId`, a `RecordKind`, and an `Owner` are read from exactly the texts that their docs name.** Every other
  text is refused with the one `RecordFault` of that type, and the text of a value reads back as that value. An `Owner`
  that is made of the users and an id gives both back, also where the id holds a colon. The name that an application
  chose for a kind passes the start exactly where it is not empty and makes a `RecordKind` behind the prefix that the
  package puts before it.
- **An end is never too early.** It comes less than a millisecond after the time that was asked for, unless that lies
  beyond the last number of 64 bits, at which every later end stands. It is never before its start, and after it for
  every duration above zero, unless the start is that last number. The seconds until an end are rounded up, so there is
  at least one.
- **Where there is no room for all that waits for the next pages, the newest stay**, as many as fit together. The errors
  of a form that is refused come last, so they are the newest: the first of what may stay of them that has room by
  itself.
- **`AppKeys::decrypt` gives back what a key of the application sealed for that purpose, and refuses every other text.**
  It tries the current key before the older ones, gives the bytes that the first of them sealed into the text, and says
  whether that was the current one. What the current key sealed opens to the same bytes, always. How a key seals follows
  HKDF of RFC 5869 and ChaCha20-Poly1305 of RFC 8439.
- **`AppKeys::url_signer` always gives a signer, and it has the keys for signed URLs.** It signs with the one derived
  from the current key of the application, and also takes what those of the older keys signed. `rattlevel_http` proves
  what its `UrlSigner` does with them.
- **No two purposes are derived alike.** The text that a derivation is bound to differs wherever two purposes or two
  seeds do, for names of less than 2^64 bytes, as every one in a real machine has. So a purpose of an application is
  never one of this package, and the cookies, the signed URLs, and the counted tries have uses of their own.
- **No request that `Csrf` judges passes where its headers name a page of another site that nobody trusts.** Where a
  request has `sec-fetch-site`, it passes for `same-origin`, for `none`, and for a trusted origin. Where it has none, it
  passes for the origin of this site and for a trusted one. Every other request that names its page is refused, and no
  token helps it. A token is asked for only where there is no `sec-fetch-site` and the origin is missing or `null`.
- **`Csrf` judges every request but three kinds**, which pass whatever their headers name: one by `GET`, `HEAD`,
  `OPTIONS`, or `TRACE`, one for a path that is, or lies below, a prefix that `Csrf::except` took, and one with a bearer
  token.
- **A request has a bearer token exactly where a header `authorization` has the scheme `bearer`**, in any case and also
  with nothing behind it. `Csrf` and `Guard` ask one function, so neither takes a broken token for none.
- **The token of a form is the value of its first field `_token`**, whatever bytes the form is made of.
- **A token against forged forms** is taken exactly where its 64 bytes are any 32 and, hidden under these, the
  HMAC-SHA-256 that the session has. So each token that the package makes is taken, whatever its random bytes are.
- **What stands for an account in the store of the counted tries** is a key in hexadecimal digits, which HKDF derives
  from the current key for that account.

Of the following it proves what comes out, and not that each function behind them always ends:

- **What a key encrypts is a text that opens to the same bytes**, whatever its random bytes are. Only what is longer
  than the cipher takes is refused.
- **A browser is asked to keep each protected cookie close.** The header that sets one says `HttpOnly`, `SameSite=Lax`,
  and `Path=/`, and the seconds until its end, which are rounded up, so there is at least one. It says `Secure` and has
  a prefix unless the policy is that of `CookiePolicy::for_plain_http`, and it names a domain only under
  `CookiePolicy::for_domain`. It says nothing else, whatever the name and the value are. So it is with the cookie of a
  session, also of one in records. A removal names the same cookie. `XSRF-TOKEN` is there for a script, so it has
  neither `HttpOnly` nor a prefix.
- **The text of a protected cookie counts for its whole name alone.** A value comes only out of bytes that a key of the
  application encrypted or signed for this name, and only before its end.
- **Nothing of one user reaches another one within a request.** Whatever a request does with its session, and in
  whichever order: once another user is signed in, or nobody, nothing in the session depends on the values and the flash
  data from before, and the session of the first user goes on for nobody else.
- **Where a sign in meets another request of its session, no value of one user goes on for another.** What the session
  holds by then goes on only where its owner is the one who signed in, or where it is still that of the guest under the
  id that the request brought. Where the guest has another id by then, what this request knew goes on, and of the
  session of anybody else, as of one that has ended, nothing does.
- **Where two requests change one session, the last change under each name stands**, and every other name keeps what the
  other request left. The names that the log calls overwritten are exactly those under which a change put away a value
  that the other request had written.
- **The values of a session take no more bytes of JSON than their bound** after a change and after such a merge.
- **A value whose end has passed takes no other one along.** Where such values are taken out, all others stay.
- **No cache that visitors share is given a response that sets a cookie, or one that says nothing of caches.** It leaves
  with `private` or `no-store` among the directives of its `cache-control`, before the first quotation mark, since what
  follows may stand in a quoted string. One that sets no cookie and names its caching keeps all of its headers, and no
  other header ever changes.
- **The user of a session changes only by a sign in, a sign out, or a sign in that is good no more**, and the session
  then stands under the id that was drawn for that step. A value, flash data, or a cookie that a request puts beside its
  session changes neither the user nor the id, and a change that fails leaves the session as it was.
- **What was judged under a sign in counts only while that one stands**: the same user, still under the same stamp. That
  holds for a new proof, a new stamp, the end of a sign in that is good no more, and the cookie that remembers the
  browser. So none of them undoes a sign out, and neither a proof nor a new stamp takes the other back, whichever comes
  first.
- **A sign out has no way back.** The session that the request brought goes on under no id after it, whatever else the
  request does. One whose sign in is good no more is left as it is, unless a sign out follows.
- **A page gets what waits for it, once.** It gets all that is not over and is for it or for whichever page comes next,
  and nothing else. What it took is gone for the next one, and what another request left in the meantime stays in its
  order.
- **A write to the records in memory is made exactly where it read the version that stands there, and has room.** Its
  version is then one more than the one that is stored, or 1 where none is. Every other write is a `false`, or an `Err`
  where the room alone is missing, and both leave all records as they were. So of two writes that read the same version,
  one at most is made, unless the record went in between: what is written after that starts again at 1. A removal takes
  exactly the version that it names, and no other record.
- **Nobody who is signed in makes room for somebody else.** A write that has no room drives out records without an owner
  alone, those that end soonest first and by their ids where they end at once, and no more than it needs. A record with
  an owner goes only by a write or a removal of its own, or once it is over.
- **The records in memory never take more than their bound**, where each counts with its texts and 256 bytes more.
- **A list holds exactly the records of its kind and its owner**, and `remove_ended` removes exactly those that are over
  and gives how many they were.

`lemmas/Laws.antt` lists the laws. Those of a sealed text hold for each answer of `AppKeys::decrypt`, and those of the
text of an id, a kind, and an owner for each `parse` and for `Owner::new`. The others speak of types that are private to
the package, or of what its private functions do, such as a write to the records in memory. They can change with these,
so they are no promise to the proofs of a caller.

What it does not show:

- That the words in `specs/` say what the URL standard and the RFCs say. They follow their sections, and the tests hold
  examples.
- That a browser sends `sec-fetch-site` and `origin` truthfully, adds no `authorization` for a page of another site, and
  holds a cookie as its attributes ask.
- That `Csrf` is told rightly whether an origin is that of this site or a trusted one. `Origin::is_site_of` and
  `PageOrigins::admits` of `rattlevel_http` answer that and state no contract, so the proofs take each answer as it is.
- That `Csrf` judges the headers, the method, and the path of the request that it has before it, and refuses by the
  verdict. It does IO, so that stands in the code alone, and the tests hold it.
- That nobody guesses a secret, or finds two texts with one digest. That rests on the kernel, on SHA-256, and on HMAC.
- That nobody makes a text that opens, or a signature, without a key, and that no two keys fit one text. That rests on
  ChaCha20-Poly1305, on HMAC, and on HKDF.
- That `AppKeys::encrypt`, `ProtectedCookie::write`, and `CsrfToken` draw good random bytes, what JSON makes of a value,
  and that `Cookies::get` of `rattlevel_http` gives the cookie of the name. The proofs hold what is made of the bytes
  once they are there, and the tests that a value comes back.
- That an id and an owner are written into JSON and read from it by the texts above. A macro does both, and states no
  contract.
- That `Redirect::to` of `rattlevel_http` takes the same texts for a path of this site. Both follow one spec, but
  `Redirect::to` promises it to no caller, so a test holds both to the same answers.
- That `MemoryRecords` hands each call on to the proven functions under a lock that it holds until the end of the call.
  That stands in the code alone, since a contract says nothing of the future that a `RecordStore` gives. What another
  store does is held by its tests.
- That the package writes a record as the version after the one that it read, and takes none that is over or of another
  kind. Both stand in the code alone.
- That one request alone gets what waits for a page. Two for the same page at once may both get it.
- That what waits for a page reads back from the session as it was written. The claims speak of the lists between the
  read and the write.
- That what a request leaves goes behind what waits already, and that of a form the errors with the old input are the
  first that may stay, and the errors alone the second. Both stand in the code alone.
- What the function of an `update` makes of a value, and which flash data come of the ones before and a new one. Nothing
  else of the session changes with them.
- That the functions which decide whose values go on, and how those of two requests come together, are told rightly what
  the other request left, and what two requests do between a read of the records and a write. That is IO, so it stands
  in the code alone, and the tests hold it.
- That a session in a cookie stays within the 4096 bytes that a browser keeps. A test holds it for the longest owner, a
  name of 64 bytes, and as many values as fit, and a longer one would be an error and never a cookie.
- That `Session` and the middlewares, which do IO, change a session through the proven calls alone. The compiler does
  not refuse a write into a field from another file.
- That `Session` draws an id for each step, and that this is another one than the id before. The first stands in the
  code alone, and the second rests on the random bytes of the kernel.
- What a handler does with a value that it read itself. It can put one of the first user back for the next one.
- Which of two that are the same a page took. Where two requests leave the same for one page in the same millisecond,
  whoever takes the one takes both.
- That the size of what waits is the one it takes in the session.
- Anything that does not stand in the two lists above.

## Not here

- No passkeys and no sign in by another site. Both end where a sign in by a password does, in `Auth::sign_in`, so a
  package or an application can add them on top.
- No second factor, and so no check of a password that signs nobody in.
- No check of a hash of bcrypt, since no published package has it: such a text is a wrong password. `PasswordResets` is
  the way out for the users of an older application.
- No mail: the application sends the link with the token.
- No store over a database or Redis, neither of the users nor of the records: they come with the packages that hold the
  connection.

## License

Apache License 2.0, see [LICENSE](LICENSE).

[rattlevel_app]: https://rattlebell.com/packages/rattlebell__rattlevel_app
[rattlevel_database]: https://rattlebell.com/packages/rattlebell__rattlevel_database
