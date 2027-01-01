# @rattlebell/rattlevel_http

The HTTP part of the web framework rattlevel: a router, handlers whose arguments come out of the request, middleware,
responses, and one rendering of every error. It turns a `Request` into a `Response` and does no more: it opens no
socket, starts no runtime, and holds no global. The server is that of [`@rattlebell/http_async`][http_async]; the
package `rattlevel_app` of the same repository puts both together.

A public function is `#[total]` only where "What is proven" says so. Every other one is partial, even if that section
names it, and a `#[total]` caller cannot call it yet. Under 0.x a minor version may break the API.

## Example

```rust
use rattlebell__rattlevel_http::{
    route_names, Dispatcher, Error, Json, Path, Result, Router, Routes, State, Status,
};
use rattlebell__serialize::Serialize;

#[derive(Clone)]
struct Users(Vec<String>);

#[derive(Serialize)]
struct User {
    id: usize,
    name: String,
}

route_names! {
    pub names AppRoutes {
        "users." { UsersShow(u64) = "show"; }
    }
}

async fn show_user(State(users): State<Users>, Path(id): Path<usize>) -> Result<Json<User>> {
    let name = users.0.get(id).cloned().ok_or(Error::of(Status::NOT_FOUND))?;
    Ok(Json(User { id, name }))
}

fn define_routes(routes: &mut Routes) {
    routes.get("/", || async { "hello" });
    routes.group(|users| {
        users.prefix("/users");
        users.get("/{id:int}", show_user).name(UsersShow);
    });
}

fn build() -> Result<Dispatcher> {
    let users = Users(vec!["Ada".to_string()]);
    Ok(Router::new().state(users).names::<AppRoutes>().routes(define_routes).build()?)
}
```

`Dispatcher::answer` gives the response to a request. A test asks it without a socket:

```rust
let client = Client::new(build()?);
let reply = client.get("/users/0").await?;
assert_eq!(reply.status(), Status::OK);
assert_eq!(reply.text()?, "{\"id\":0,\"name\":\"Ada\"}");
```

A `Client` keeps nothing between two requests. A `Browser` over it is a visitor: it sends the cookies back that the
application set, asks for pages, and says of each request that a page of the own site sent it. So a test signs in as
people do, and sees the page or the redirect that they get where a program gets JSON.
`form_with_files` writes a form as a browser sends one with files:

```rust
let ada = Browser::new(&client);
let reply = ada.post_form("/sign-in", &[("name", "ada"), ("password", "correct horse")]).await?;
assert_eq!(reply.location()?, "/photos");

let photo = Upload::new("tea.png", Some("image/png"), png_bytes);
let form = Request::builder(Method::Post, "/photos").form_with_files(&[("title", "Tea")], &[("photo", photo)]);
assert_eq!(ada.send(form).await?.status(), Status::SEE_OTHER);
```

- It is one visitor of one site over HTTPS: it sends every cookie with every request, whatever its `Path`, `Domain`, and
  `Secure` say. A cookie goes by a `Max-Age` of 0 or an `Expires` that is over, and by `drop_cookie`.
- `copy` gives another visitor with the same cookies, such as a thief of one, and `set_cookie` sets one by hand.
- It names `accept: text/html,*/*;q=0.8` and `sec-fetch-site: same-origin`, each only where the request does not, such
  as that of a script that asks for JSON. `send_as_it_stands` sends the cookies alone.
- It follows no redirect.

## Routes

An application writes its routes in one place, with `Router::routes`; nothing is found by itself. A pattern matches a
whole path, segment by segment, each decoded once:

| Pattern                 | Takes                                                                                  |
| ----------------------- | -------------------------------------------------------------------------------------- |
| `/users`                | the text itself; a slash at the end is another path                                    |
| `{id}`                  | one segment that is not empty                                                          |
| `{id:int}`              | digits; so also `alpha`, `alnum`, `slug` (letters, digits, `-`, `_`), and `uuid`       |
| `{kind:movies\|songs}`  | one of the texts                                                                       |
| `{tab?}`, `{id:int?}`   | the same or nothing, at the end alone                                                  |
| `{path*}`               | all segments that are left, at least one, at the end alone; none empty or with a `%2F` |

- **The order of the routes never counts.** Where several patterns match, the more specific one answers, judged segment
  by segment from the left: a text, a list, a constraint, `{id}`, `{path*}`. All routes are compiled into one table, so
  a match is one step per segment, however many routes there are.
- **Every fault is told at the start.** `Router::build` gives all of them at once, as `Faults`: a bad pattern, two
  routes that answer one request, a handler that asks for a state nobody gave, a name without a route.
- The table has a bound of 65,536 states, and one past it is a fault of the build. Only patterns that cross each other
  come near it, such as 250 of the form `/a/{id}` beside 250 of the form `/{id}/b`.
- `GET` answers `HEAD` too, unless a route for `HEAD` is as specific. A path with routes for other methods alone is a
  405 with `allow`, and `OPTIONS` without a route of its own a 204 with `allow`. `Routes::fallback` answers what no
  route of its group has.
- A path with a broken escape, bytes that are no UTF-8, a control character, a backslash, or a dot segment is a 400 and
  reaches no route.
- Names are types that `route_names!` declares, so a misspelled name does not compile. A declared one without a route
  is a fault of the build, as an empty one is, one that stands twice, and one that `Router::names` was not given. Each
  is a `NameFault`, which the lists of other packages give too.

`Dispatcher::routes` lists what was built, the routes that a package adds among it, so a test can hold all of them to a
rule of the application:

```rust
for route in build()?.routes().iter().filter(|route| route.pattern().starts_with("/admin")) {
    assert!(route.middleware().contains(&Some("RequireToken")), "{} is open", route.pattern());
}
```

- A `BuiltRoute` gives its `pattern` with the prefixes of its groups, its `name`, and its `methods`, `HEAD` among them
  where it answers that for a `GET`. A route has no method where more specific ones take every path of it.
- `middleware` gives the names of what stands around the handler, from the outside in: that of the groups, then its own.
  One that says no name is a `None`, see "Middleware". `Dispatcher::global_middleware` gives those of `Router::global`.
- A name says which middleware stands there, and not what it refuses. So the test above names one that lets no guest
  through, while a middleware that only finds out who asks may stand around an open route.
- A fallback is not in the list, since it has neither a pattern nor a method.
- The command `route:list` of `rattlevel_app` shows this list for a whole application.

## Handlers and extractors

A handler is an async function of up to eight arguments. Each comes out of the request by the trait `Extract`, in their
order, and the first that fails answers the request:

| Argument                                 | Gives                                               | Fails with    |
| ---------------------------------------- | --------------------------------------------------- | ------------- |
| `Path<T>`                                | the parameters: one value, a tuple, or a struct     | 404           |
| `Query<T>`                               | the query as a struct                               | 400, 422      |
| `Form<T>`                                | the fields of a form                                | 400, 415, 422 |
| `Json<T>`                                | the value of a JSON body                            | 400, 415, 422 |
| `Valid<T>`                               | an input that passed every rule, see "Validation"   | these, 403    |
| `Text`, `Bytes`                          | the whole body, of any content type                 | 400           |
| `Multipart`                              | the parts of a form with files, one after the other | 400, 415      |
| `Cookies`, `Headers`                     | what the client sent                                |               |
| `State<T>`                               | a clone of a value the router was given             |               |
| `FieldErrors`, `Flash`                   | what the last request of the client left            |               |
| `RequestParts`, `RequestBody`, `Request` | the head, the body as it comes, both                |               |
| `Result<T>` of any of them               | the failure itself, for the handler to answer       |               |

A 400 is what does not read, a 422 what reads and does not fit its type, and a 415 a body of another content type.
Whatever reads the body gives a 413 past its limit and a 408 for a client that is too slow. The limit is 2 MiB, and the
middleware `BodyLimit` sets another.

What no request of the route can give is a fault of the build: a state the router was not given, a body that a middleware
or another argument takes before, and a `Path<T>` that asks for a name the pattern lacks or for another count of
parameters. A value that comes from a middleware is one where its extractor asks for it, see "Middleware".

The JSON of a 422 names the field and what is wrong with it, and never its value:

```json
{
  "message": "A value of the request does not fit.",
  "errors": { "items[0].price": ["This must be a number."] }
}
```

That member is a `FieldErrors`: each field by its path, with the texts of what is wrong. A page that shows its form
again takes one as an argument, and beside it a `Flash`, the values that one request leaves for the next, such as
`Saved.` after a redirect. Both come out of the extensions of the request and are empty where no middleware put any. The
middleware of a session is what keeps them between two requests; this package only says how they look, so that a session
and a page need not know each other.

The texts of a path, a query, and a form become numbers, bools, lists, and `Option`s as the module `fields` says, which
is public for any other source of texts.

An application writes an extractor of its own by an impl of `Extract`. A middleware puts a value into
`request.extensions_mut()`, and the extractor takes it out: a session or a user reaches a handler the same way as a
parameter of the path.

A handler gives anything that is an `IntoResponse`: a text, `Html`, `Json`, `Redirect`, a `Status`, a `Body` that
streams, `(Status, T)`, a `Response`, or a `Result` of one of them. `Redirect::to` takes a path of the own site and
refuses every text that a browser would take for another; `Redirect::away` names another site on purpose.
`Response::as_download` has the browser save what it gets under a name. A 1xx ends no request, so a response with one
becomes a 500, but for the 101 of the next section.

### Taking a connection over

A handler that gives an `Answer<AnySocket>` of `http_async` with an upgrade answers with a 101, and from then on the
connection is its own. A package for the other protocol makes the upgrade, such as [`websocket_async`][websocket_async]:

```rust
async fn join(Service(handle): Service<Handle>, parts: RequestParts) -> Answer<AnySocket> {
    let policy = Policy { origins: Origins::Only(vec!["https://example.com".to_string()]), ..Policy::default() };
    accept(&handle, &parts.to_wire(), &policy, talk).unwrap_or_else(|refusal| Answer::Reply(refusal.response()))
}
```

An `Answer::Reply` is such a refusal: the client gets its status, its headers but for those of its body, and the page of
any other error.

`Service` is that of `rattlevel_app`, whose server runs each connection over an `AnySocket`, a socket of any type. A
server of your own does the same, since `Response::into_wire` gives the answer for one. It costs a boxed future for each
read and each write.

- Every middleware runs as for another request, before the connection changes hands: a login, a limit, and the log,
  which sees the 101. One that gives the response another status or another body takes the upgrade back.
- The client gets the headers that the upgrade was made with, and none that a middleware adds, such as a cookie.
- A client that offered no upgrade gets a 500, which the log sees. One that offered another protocol than the handler
  speaks gets an empty 500 from the server, which the log does not see, so a handler judges the offer first, as `accept`
  does.

## Validation

`input!` declares an input as a struct with the rules of each field, and `Valid` gives it to a handler, which runs only
once the request fits the struct and passes every rule:

```rust
input! {
    #[derive(Debug, Clone)]
    pub struct StoreBooking by may_book {
        pub title: String = [required => "Give it a title.", max_length(80), passes(is_calm)] then [is_free],
        pub starts: DateTime = [min(today())],
        pub ends: DateTime = [above(starts)],
        pub delivery: Option<String> = [required if plan.is_filled(), one_of(&["post", "bike"])],
        pub plan: Option<Upload> = [max_length(1_000_000), file_kind(&[FileKind::Pdf])],
        pub tags: Vec<String> = [max_length(5), distinct] each [required, max_length(20)] or Vec::new(),
        pub address: Address,
    }
}

input! {
    #[derive(Debug, Clone)]
    pub struct Address {
        pub city: String = [required],
        pub post_code: String as "postCode" = [required, digits],
    }
}

/// Who may submit it. A `false` is a 403.
async fn may_book(Path(room): Path<u64>, State(rooms): State<Rooms>) -> Result<bool> {
    Ok(rooms.is_open(room))
}

/// A rule of the application.
fn is_calm(title: &String) -> Option<FaultKind> {
    title.contains('!').then(|| FaultKind::new("calm", "This must hold no exclamation mark."))
}

/// A rule of the application that asks somebody.
async fn is_free(title: String, State(bookings): State<Bookings>) -> Result<Option<FaultKind>> {
    let is_taken = bookings.has(&title).await?;
    Ok(is_taken.then(|| FaultKind::new("taken", "This title is taken.")))
}

async fn store(Valid(booking): Valid<StoreBooking>) -> Result<Redirect> {
    …
}
```

- **Every input says who may submit it**, by `by`: `Anyone`, an async function that takes extractors as a handler does,
  or a value with the trait `Submitter`. `Valid` takes no input without it, so one that says nothing does not compile.
  It is asked before a byte of the body is read. A struct within another input leaves `by` out.
- **One extractor for every source.** `Valid` reads the query of a `GET` or a `HEAD`, and the body of any other request
  by its content type: JSON, a form, or `multipart/form-data` with files. A field that the struct does not name is
  passed over.
- **All faults are told at once**, up to 100, each under the path of its field. A rule about a value holds for a field
  that has none, so `required` alone asks for one, and its fault ends the rules of its field. An item of a list that is
  null is judged like a field that is, and where one cannot be read, the rules behind `each` judge the others.
- **The rules behind `then` are async**, and get the value and up to eight extractors. They run last, one after the
  other, for each value without a fault. An input without a fault may ask 1000 of them and is a 413 above. For a list,
  let one function look up all items: it gives a `Vec<InputFault>`, each `in_index` of its item. Put a `max_length`
  before it.
- What an extractor of `by` or `then` lacks, such as a state nobody gave, is a fault of the build.
- `Valid` takes forms, and a browser sends one from any site: a route that trusts a cookie needs a guard against forged
  forms before it, which is not in this package.

### The types of a field

| Type                                         | Takes                                                                  |
| -------------------------------------------- | ---------------------------------------------------------------------- |
| `String`, `bool`, the integers, `f32`, `f64` | the value, in a query and a form from its text                         |
| `DateTime`                                   | a time of RFC 3339 with its offset, held in UTC                        |
| `Url`                                        | a URL with a scheme and a host, but none that runs a script            |
| `IpAddr`, `Ipv4Addr`, `Ipv6Addr`             | an IP address                                                          |
| `Upload`                                     | a file of a form, whole in memory, within the limit of the body        |
| `Option<T>`                                  | the same, or `None` for a field not sent, a null, or a blank one       |
| `Patch<T>`                                   | the same, `Null` for a null or a blank one, and `Missing` for no field |
| `Vec<T>`, `BTreeMap<String, T>`              | a list, or a map with keys of up to 255 bytes; `each` judges the items |
| a struct of `input!`                         | a nested one with rules of its own; `Box` it where it holds itself     |
| a type behind `field_type!`                  | what the `Deserialize` of a type of the application reads, as an enum  |
| `Parsed<T>`                                  | what the `Deserialize` of a type of another package reads              |
| `Secret<T>` of `rattlevel_app`               | the same for a password, which no debug print, log, or old input shows |

- A `String` holds no zero byte, and neither does the key of a map: PostgreSQL has no place for one in a text, so the
  first query that names it would be an error of the server. `Parsed<String>` takes any text.
- `Patch` is what a partial update needs: a field that is not sent stays as it is, and a null clears it.
- `Upload::kind` reads the kind of a file from its first bytes. Its name and its content type are claims of the client,
  so `image` and `file_kind` go by the content, and only `extension` by the name.
- A field without rules has to be sent all the same, unless its type has a value for one that is not, or `or` gives one.
  `required`, `filled`, and their kin go by what was sent, whatever its type makes of it: null, a blank text, and an
  empty list, map, or file fill no field, and neither does the value of an `or`.

### The rules

Each is a function of the module `rules`. A text behind `=>` takes the place of its own, and `if` in front of that says
when it counts, by any field of the struct:

| About           | Rules                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------- |
| presence        | `required`, `filled`, `present`, `missing`, `prohibited`, `accepted`, `declined`            |
| length          | `min_length`, `max_length`: characters of a text, items of a list or a map, bytes of a file |
| order           | `min`, `max`, `above`, `below`, each against a value, another field, or `today()`           |
| numbers         | `multiple_of`, and `decimal` for an amount of money as a text                               |
| texts           | `alpha`, `alpha_num`, `alpha_dash`, `ascii`, `digits`, `lowercase`, `uppercase`             |
| ends of a text  | `starts_with`, `ends_with`, `doesnt_start_with`, `doesnt_end_with`                          |
| passwords       | `letters`, `mixed_case`, `numbers`, `symbols`                                               |
| formats         | `email`, `date`, `json`, `base64`, `hex_color`, `mac_address`, and `schemes` of a `Url`     |
| ids             | `uuid`, `uuid_version`, `ulid`                                                              |
| choices         | `one_of`, `not_one_of`, `same`, `different`                                                 |
| lists and maps  | `distinct`, `contains`, `doesnt_contain`, `required_keys`, `allowed_keys`                   |
| files           | `image`, `file_kind`, `extension`                                                           |
| the application | `passes(function)`, and `holds(rule)` for a type with the trait `Rule`                      |

`alpha` and its kin take the letters of any script, as `char::is_alphabetic` knows them. A mark that is a character of
its own can be none there, such as a tone mark of Thai, the virama of Hindi, or an accent sent behind its letter, so
many a word with one is refused. For the name of a person, take `passes` with a function that says what the application
allows. The rules of order hold for a blank text, whatever they compare it with.

Whoever knows the rules of the model finds most under their name. The others are said by these:

| In the model                           | Here                                                           |
| -------------------------------------- | -------------------------------------------------------------- |
| `min`, `max`, `size` of a text or list | `min_length`, `max_length`, or both                            |
| `between`                              | `min` and `max`                                                |
| `gt`, `gte`, `lt`, `lte`               | `above(field)`, `min(field)`, `below(field)`, `max(field)`     |
| `after_or_equal:today`                 | `min(today())`                                                 |
| `confirmed`                            | `same(field)` on the repetition                                |
| `required_with`, `required_if`, …      | `required if field.is_filled()`, `required if field.is(value)` |
| `integer`, `boolean`, `ip`, `url`, …   | the type of the field                                          |
| `nullable`, `sometimes`                | `Option`, `Patch`                                              |
| `in`, `not_in`                         | `one_of`, `not_one_of`, or better an enum behind `field_type!` |
| `mimes`, `mimetypes`                   | `file_kind`                                                    |

### What the client gets

Each fault is a `FaultKind`: a name, parameters, and a text. `Messages`, a value for the state of the router, words them
anew by the name and the parameters, such as in the language of the client. No text and no parameter of this package
holds a value that the client sent.

- A client that wants JSON gets the 422 with the member `errors` that stands above. Any other gets a page that lists the
  faults.
- The `InputErrors` in the extensions of that response hold the faults, and for a client that wants a page also what it
  had filled in, in a form or in a query. A file is not among it, and neither is what was sent as a list or a struct and
  a `Deserialize` reads as a whole, since a part of it can be a secret that its type alone knows of. A single text is,
  so `Secret` stands around the whole type of such a field, as in `Secret<Parsed<Tokens>>`. The middleware of a session
  takes both from there, the faults as the `FieldErrors` of `InputErrors::texts` and the old input into a `Flash`, keeps
  them for the next request, and answers with a redirect to the form.
- A handler that finds a fault itself answers in the same form: `InputErrors::of_field("name", kind).into_error()` puts
  one `FaultKind` on a field, and `InputErrors::new` takes several faults, also deeper ones.

### For other packages

- **Who may submit**: a type with the trait `Submitter`, which takes the user out of the extensions of the request.
- **A rule that asks a database**: a type with the trait `AsyncRule`, which finds its pool by `request.state()` or
  through an extractor, and says in `check` that it needs it.
- **A type of a field**: `FieldType`, by `field_type!` for one with a `Deserialize`, and by hand for a wrapper.
  `Reading::read_secret` reads for a wrapper of a secret, such as the `Secret` of `rattlevel_app`: what it reads is not
  among the old input, and no fault of its `Deserialize` tells a part of it.
- `input!` works in a program and not in a library, since its functions need the mark `#[unconfined]` there, which no
  macro of another package can write. A library that offers an input writes its `FieldType` and its `Input` by hand.

## Errors

`Error` holds a status, a message for the client, and a detail for the log. `?` turns any error with a `Display` into a
500 with its text as the detail. For another status, name it:

```rust
let user = find_user(id).ok_or(Error::of(Status::NOT_FOUND))?;
let age: u8 = text.parse().map_err(|_| Error::new(Status::BAD_REQUEST, "The age is no number."))?;
```

- An error stays a value until the last middleware has run. Then it becomes JSON, a page, or a text, whichever the
  client likes best, or what `Router::render_errors` makes of it.
- **The client never sees a detail** unless the router was built with `debug(true)`, which is for the machine of a
  developer alone. A renderer of the application does not get it either.
- The detail of a 500 is what an application logs. `?` puts the text of the error there, so an error type whose
  `Display` holds a personal value brings that value into the log. `Error::log_text` gives it, or the message of an
  error without a detail.
- `Err(Status::NOT_FOUND)?` is a 500, since a `Status` has a `Display` as any error has. Write `Error::of`.

`Error` is that of a request. The faults of the start, such as a `PathPrefixFault`, the `HeaderFault` of
`SecurityHeaders::with`, or the `BuildErrors` of a router, are each a `std::error::Error`, so a `main` that gives a
`Result<(), Box<dyn Error>>` takes them by `?` and prints their texts. What takes a list of texts, such as
`TrustedHosts::new` or `PageOrigins::new`, gives the faults of all its entries at once, as `Faults`. One error of
another package is none, `KeyTooShort` of the `Signer` that a `UrlSigner` takes: give its text, by
`.map_err(|fault| fault.to_string())?`.

## Middleware

A middleware is an async function from a `Request` and a `Next` to a response, or a struct with parameters that has the
trait `Middleware`. It can change the request before `next.run(request).await` and the response after, or answer itself.

They run in this order, and in the reverse one on the way out: those of `Router::global`, those of each group from the
outside in, those of the route, and in each step in the order they were added. The global ones run before the match, so
they see every request, one for a path without a route too, and `request.route()` is `None` there.

`Dispatcher::wrapped_in` puts one more around everything, the rendering of errors among it. It sees what the client
gets, and beside that the error with its detail and the `RouteMatch`, which is what a log of requests needs.

A struct says by the constant `Middleware::NAME` how a list of the routes shows it, such as
`const NAME: Option<&'static str> = Some("RequireToken");`, and each public middleware of these packages does. Rattle
tells no name of a function, so a guard that a list should show by its name is a struct.

A middleware can be missing, or stand behind one that needs it, and the build tells it where both sides say so. By
`Middleware::check` one tells which types it puts into the extensions of the request, and what it needs itself:

```rust
impl Middleware for OpenVisit {
    fn check(&self, facts: &mut RouteFacts<'_>) -> Vec<String> {
        facts.give::<Visit>();
        <(State<Visits>,)>::check(facts)
    }

    async fn handle(&self, mut request: Request, next: Next) -> Response {
        let (State(visits),) = match <(State<Visits>,)>::take(&mut request).await {
            Ok(taken) => taken,
            Err(error) => return error.into_response(),
        };
        request.extensions_mut().insert(visits.open());
        next.run(request).await
    }
}
```

- The router asks each middleware of each route from the outside in, then the arguments of the handler. An extractor
  asks by `RouteFacts::need_given` for the type it takes out, and takes it by `RequestParts::need_given`. An async
  function as a middleware says nothing of what it gives, so a value that an extractor asks for this way comes from a
  struct.
- The router does not ask what stands around it by `Dispatcher::wrapped_in`. So an extractor whose middleware may stand
  there, such as `RequestId`, does not ask at the build, and without its middleware each request is a 500.
- A tuple of extractors, the trait `Arguments`, judges and takes what the middleware needs of a request, as the
  arguments of a handler are judged and taken. `AsyncFunction` is the other half of a handler: a middleware that takes a
  function of the application, with extractors as its arguments, is written once over both.
- The body is taken once along the route, by one middleware or by the handler. A middleware that only looks for a field
  in it calls `Request::peek_body`, which leaves the body for the handler, and asks `RouteFacts::need_body` in its
  `check`, so that the build tells one that stands behind another that takes the body.
- `Origin` is the origin of a site, as the header `origin` names one, and `Origin::is_site_of` says whether it is the
  site that a request was sent to. `PageOrigins` is a list of them, never empty, whose pages may do what those of
  another site may not. It is read from a text with commas too, so an application writes it once, as a field of its
  configuration, for all that ask for such a list. `fields::CommaList` reads any other such list.
- A package that matches names of its own, such as those of channels, puts their parameters into the request by
  `RequestParts::set_parameters`, where `Path` reads them as it reads those of a path. At the start it asks the
  extractors of all its names within one call of `RouteFacts::with_parameters`.

### The middleware of this package

None runs unless the application adds it. These are global, and this is their order, since the client and the host of a
request are what the later ones go by:

```rust
let router = Router::new()
    .global(AssignRequestId::new())
    .global(TrustedProxies::new(vec!["10.0.0.0/8".parse()?]))
    .global(SecurityHeaders::new().strict_transport(Duration::from_secs(31_536_000), true))
    .global(TrustedHosts::new(&["example.com", "*.example.com"])?)
    .global(Cors::for_origins(&PageOrigins::new(&["https://app.example.org"])?).below("/api")?)
    .global(maintenance)
    .routes(define_routes);
```

- **`AssignRequestId`** gives each request a `RequestId`: an argument of a handler, a value in the extensions of request
  and response, and the header `x-request-id`.
- **`TrustedProxies`** takes the address of the client from `x-forwarded-for` and the scheme from `x-forwarded-proto`
  where the connection comes from a network the application names. Where anyone else sends such a header, it is removed.
  It takes the host of the site from `x-forwarded-host` only after `reading_host()`, because many proxies hand that one
  through as the client wrote it.
- **`SecurityHeaders`** adds `x-content-type-options`, `x-frame-options`, `referrer-policy`, and
  `cross-origin-opener-policy`, and over https `strict-transport-security` where the application asks for it. A header
  the response has itself stays. It writes no `content-security-policy`, which only the application can know.
- **`TrustedHosts`** answers a request for a host the application did not name with a 400. Without it, a link or a
  cached page made of `request.host()` can lead to the site of an attacker.
- **`Cors`** tells browsers which pages of other sites may read a response, and answers a preflight. It guards no route:
  every other request reaches its handler whatever its origin.
- **`Maintenance`** is a switch whose clones share it. While it is on, each request is a 503, but for the prefixes of
  `except` and the networks of `letting_in`. It is the switch of one process, and off after a restart.

The prefix that `Cors::below` and `Maintenance::except` take is a `PathPrefix`: it is written decoded, as a pattern is,
and holds whole segments. It is no pattern itself, so one with a brace, such as `/users/{id}`, is a fault of the start,
as are one that no path has, such as `/a%20b`, and an empty text.

These stand on a route or a group as well as before all:

- **`BodyLimit`** sets how large a body may be, in place of 2 MiB. The innermost one counts, larger or smaller.
- **`RequireSignature`** answers a URL that no `UrlSigner` of the application signed, or whose time is over, with a 403,
  and each URL with a 500 while the clock of the machine cannot be read.

## URLs and files

`Urls`, an argument of a handler, makes the path of a named route. The compiler checks the types of the parameters, and
`path` their values against the pattern, so what it gives always matches that pattern. `UrlSigner` signs a path and its
query until a time. It stands on the `Signer` of the package `cookie`, which this one gives on, and whose
`with_retired_key` takes an earlier key:

```rust
use rattlebell__rattlevel_http::rattlebell__cookie::Signer;

let signer = Signer::new(&key).map_err(|fault| fault.to_string())?;
let router = Router::new().state(UrlSigner::new(signer));

async fn invite(urls: Urls, State(signer): State<UrlSigner>) -> Result<String> {
    let path = urls.path(InvitesShow, (7,))?;
    let now = UNIX_EPOCH + UNIX_EPOCH.try_elapsed()?;
    let signed = signer.sign(&path, now + Duration::from_secs(86_400))?;
    Ok(urls.absolute(&signed)?)
}
```

- `try_elapsed` gives an `Err` where Linux does not let the process read the clock. `SystemTime::now` ends it there.
- `absolute` puts the text of `Router::site` before a path, and never the host of a request.
- A signed URL is a bearer token: whoever has it can use it, any number of times until its end. The signature covers the
  path and the query, not the host, the method, or the body.
- A path is encoded for a URL and not for HTML, so a page escapes it as any other text.

`Files::below` sends the files of one folder, and keeps those that people upload. The name can come from the client as
it is: one that leads out of the folder, by `..` or by a link, is the same 404 as a missing one, and so is a hidden
file.

- `send` takes the name of one file, as a parameter `{name}` gives it, and `send_path` a path below the folder, as
  `{path*}` does. A `/` in a name is a 404: a client can send one as `%2F` within a segment, and so could reach a
  subfolder that the middleware of another route guards.
- A file that somebody uploaded goes out by `files.send(&name).await?.as_download(&shown_name)`, so that the browser
  saves it. A page or an SVG among such files would run its scripts in the name of the site.
- `keep` writes an `Upload` right into the folder and gives the name that it drew, which nobody guesses and which ends as
  the content does. The name is given once the whole file is on the disk, and no file is replaced. Store that name, and
  never the one of the client. An upload that is no `FileKind` is a 415, so let the rule `file_kind` judge the field
  before. No part of a file stays after an error, nor where the call is dropped before its end. A process that is killed
  in the middle can leave a part of a file under a name that nobody got.
- `remove` removes a file by its name. One that is not there is no fault, and a name that `send` refuses is the same
  404, such as that of a hidden file, a folder, or a link that leads out of the folder. Every folder and link stays.

  ```rust
  let photo = files.keep(&new.photo).await?;
  if let Err(fault) = write_tool(&new.name, &photo).await {
      files.remove(&photo).await?;
      return Err(fault);
  }
  ```

- `media_type_of` tells the content type of a file by the ending of its name, for any other place that sends one.

## Connections to other servers

A package for the client of another server, such as the driver of a database, takes any `Connector` of
[`net_async`][net_async] and keeps it as an `AnyConnector`, whose sockets are each an `AnySocket`. So it can name the
type of its connection, and one connector serves all its servers, since a clone is the same one. It costs a boxed future
for each connect, each read, and each write.

## What an application has to know

- **A panic ends the process**, with every other request in it. Nothing in Rattle catches one, so no function of this
  package panics on what a request holds, and a handler must not either: no `unwrap` on a value of a request, no index
  without a check. Each fault is an `Err`.
- A value of the state, of the extensions, or of `State<T>` is a plain struct without type parameters. The verified
  build of bell refuses a `Vec<String>` or an `Arc<Pool>` there, so wrap it in a struct. `State<T>` clones it for each
  request, so it holds what is shared behind an `Arc`.
- `request.host()` is what the client wrote, unless `TrustedHosts` stands before. `client_ip`, `scheme`, `host`, and
  `port` are those of the connection until `TrustedProxies` or another middleware sets others.
- A middleware of your own that tells clients apart by their address goes by `Network::of_client(request.client_ip())`:
  a client of IPv6 changes the last 64 bits of its address as it likes. It is a good guess and no identity: several
  clients share one address of IPv4 behind a NAT, and one client of IPv6 can have many such networks.
- A body that streams and fails has no response any more, since its status is sent. The server cuts the connection.
- The functions that write routes down are `#[unconfined]`, so a library that offers routes marks its own functions so.
  A program needs no mark.
- `Error`, `Response`, `Request`, `RequestParts`, `AnySocket`, and `TypeMap` hold bodies, closures, sockets, or values of
  any type, so they derive no comparison, and all but `Error` no `Debug`. That of `Error` leaves its members and its
  extensions out.
  `Cookies` and `Browser` have neither, since a cookie is often the key to a session. Nor have `UrlSigner` and
  `RequireSignature`, which hold keys, and `AnyConnector`, `Urls`, `Files`, and `Maintenance`, whose clones share one
  thing. `Messages` holds a closure, and `Field`, `Reading`, `Members`, and `Slot` live for one request alone, so they
  have neither too. `Anyone` and `Today` say one thing and have nothing to compare. A `Flash` has no order, since the
  `Value` of the package `json` has none.
- The `Debug` of `InputFault`, `InputErrors`, `FieldErrors`, `Flash`, and `Upload` leaves out what the client sent: a
  path, whose keys a client can choose, the old input, and the name and the content of a file.

## What is proven

`bell check`, the verified build of bell, proves this, and no proof takes an axiom:

- **What a type gets that reads itself** from the parameters of a path, the fields of a query or a form, or a single
  text, through the `Source` of [`rattlebell__serialize`][serialize]:
  - A text that is wholly an integer within an `i128`, a finite float, or one of the words of a bool is that value where
    the type asks for its kind. An empty one is null, unless the type asks for a text, and any other stays the text,
    which the type refuses.
  - A name that stands several times is a list in its order, and one that stands once is a list of one where the type
    asks for a list. Keys that are all numbers are a list in the order of the numbers where the type asks for one. In
    each other case keys are a map.
  - The parameters of a path are a list in the order of its pattern, or a map by their names, which leaves out one that
    the path does not have. A single one is a text to any other type, and null where the path does not have it.
  - A file is of no kind that a type can ask for, so a type gets another kind there, which it refuses.
- **A list of faults is never empty.** `Faults` holds this as its invariant. `Faults::check` gives `Ok` exactly for an
  empty list, and else the same faults in the same order, which `faults` gives back. A single fault becomes the list of
  it alone. `Faults::both` gives both values, or the faults of the first step before those of the second, and loses
  none. `add_once` puts an entry at the end of a list where none equal to it is there, and else leaves the list as it
  was. All of them are `#[total]`. What reads a list item by item, such as the hosts of `TrustedHosts::new`, goes by a
  function that gives one value for each item in order, or the faults of the refused ones in order, the first 100 at
  most. That one is not `#[total]`, since it takes any iterator and any reader of an item.
- **No text of a client becomes markup in the page of an error.** `escape_html` writes each `&`, `<`, `>`, `"`, and `'`
  as a reference, and leaves every other character as it is. The page is stated to the byte: its title, the message, a
  line for each fault with its path, and the detail all stand escaped in it. So is the plain text, which escapes
  nothing. `escape_html` is `#[total]`.
- **Which form an error takes.** Each entry of an `accept` is read as RFC 9110 writes it, and no comma or semicolon
  within a quoted string cuts it. Of the entries that take a form the closest one decides, `text/html` before `text/*`
  before `*/*`, and the greatest weight among equals. An entry whose subtype ends in `+json`, such as
  `application/problem+json`, counts for JSON too. The form with the greatest weight wins, JSON before the page before
  the text among equals. A client that names nothing gets JSON, and one that takes none of the three the text. A weight
  without the form of the RFC counts as 0, and none is above 1. A blank is a space or a tab, so any other, such as
  U+00A0, belongs to the name or the value beside it.
- **Where an input is read from.** A `Valid<T>` reads the query exactly for a `GET` and a `HEAD`, so no link fills in
  what a form left out. For any other method the `content-type` names one source: JSON, a form, a form with files, none
  where the header is missing, and a refusal for every other type. JSON is `application/json` and each type whose
  subtype ends in `+json`, such as `model/gltf+json`. `Form`, `Json`, and `RequestParts::is_form` go by the same
  reading. `name_media_type` gives the text before the first `;` without the spaces and tabs around it, in lower case.
- **What a file is.** `FileKind::of` answers for a content of any length down to none, and gives a kind exactly where the
  content has the mark of its format: the first bytes it prescribes, for an MP4 and an AVIF the main brand behind
  `ftyp`, such as `isom` or `avif`, for a BMP its two letters with the four null bytes and the size of its second
  header, and for an MP3 its ID3 tag or, where no other mark stands, the header of a frame. Where two marks stand in one
  content, one at the start comes before the brand behind it. Each kind has the usual ending and the content type of its
  format, and `is_image` holds exactly for JPEG, PNG, GIF, WebP, BMP, and AVIF, so never for an SVG. `media_type_of`
  goes by the text behind the last dot of a name, in either case, and gives `application/octet-stream` for each that its
  table does not list. All of them are `#[total]`.
- **What the path of a request reads as.** Each path has one right reading: its segments with what each decodes to, or
  the fault it is refused with. The first segment with a fault decides, and of its faults the first in the order of
  `PathFault`. The reading always ends and never panics, whatever a client sent.
- **What lies below a prefix.** `RequestPath::starts_with` answers `true` exactly where the segments of the prefix are
  the first ones of the path, each the same byte for byte. So `/admin` covers `/admin/users` and not `/administrator`.
  The `parse` of a `PathPrefix` has one right answer for each text, its fault included. Both are `#[total]`.
- **Which names `Files` takes.** `send` and `remove` take one name, and `send_path` several with one `/` between them. A
  name is not empty, is neither `.` nor `..`, and holds no `/`, no `\`, and no control character. The type of a taken
  path holds this as its invariant, and nothing else becomes a path below the folder: that path is the folder joined
  with the names, so its components are those of the folder, then the names, and nothing else. A name that starts with a
  `.` is taken only where the check is told that the hidden files are shown, which the type does not remember. The proof
  is of this check: the three methods ask it first, but read or write files too, so they state no contract themselves.
- **What a signed URL is, and when it is taken.** `UrlSigner::sign` has one right answer for each key, path, and end:
  the URL to the byte, or the fault. `verify` answers `Ok` exactly where one of its keys signed the URL for an end that
  is not over, `Expired` where one did and the end is over, `Missing` for a URL without the parameter, and `Invalid`
  where no key signed it for any end. `UrlSigner::new` and these two are `#[total]`, so no text of a client ends the
  process there.
- **No line of a header ends early.** Each byte of the `content-disposition` of a download is a visible character of
  ASCII or a blank, whatever name a client gave an upload, and what the header says of the name is stated to the byte.
  The target that `Redirect::away` takes holds visible characters of ASCII alone, and no `\`. So does the path that
  `Redirect::to`, `Urls::absolute`, and `sign` take, which also starts with one `/` and not with two.
- **The forms of a text.** `is_word`, `is_atom`, `is_host_label`, and `split_email` answer exactly what they state, with
  the first rule that an address breaks as its fault, and are `#[total]`. `parse_digits` gives `None` for each text with
  a byte that is no digit, and else what `parse` of the type gives, and is `#[total]` where that `parse` is. `parse_day`
  gives the first instant in UTC of a text `YYYY-MM-DD` that names a day of the calendar, and `None` only for a text
  that names none. It is `#[total]`, and so are the checks of a UUID, whose digits stand in either case, and of a URL,
  whose host is not empty and whose scheme counts in any case.
- **What a parameter of a route takes.** The match of one parameter has one right answer: as many segments as its `?` or
  its `*` lets there be, each one that its constraint admits and that a path can hold. `Urls::path` asks it for each
  value. A constraint such as `int` names a class of texts, and of two classes that share a text, one lies within the
  other. So each text has one narrowest class, by which the table of the routes looks up the next step. The narrower
  class has the lower rank and wins, but for that of a `{path*}`, which comes last. The lookup of a path is `#[total]`.
- **The readers of these headers never panic**, whatever a client wrote: what judges the text of an `accept`, a
  `content-type`, an `origin`, or an `x-forwarded-…`, and what holds a `host` against the trusted ones. Each of these
  functions, `name_media_type` among them, is `#[total]` too, but for those that parse an address of IP out of the text.
  `Network::contains` and `Network::of_client`, which take an address that is parsed, are `#[total]`, and so are
  `is_parameter_name` and `Scheme::as_str`.
- **Laws for the proofs of a caller**, in `lemmas/Laws.antt`. Import them from
  `Rattle.rattlebell__rattlevel_http.specs.Lemmas.Laws`: `below_nothing`, `below_shorter`, and `below_each` say what
  lies below a prefix, one segment after another, and `below_no_server` and `below_no_refused` that nothing but
  segments does. So a guard of `/` holds neither the `*` of `OPTIONS` nor a refused path. By `signed_is_taken`, `verify`
  takes what `sign` gave until its end, also by a key that has retired since. By `one_end`, a URL has one end at most.
  By `no_markup` and `only_references`, an escaped text holds no `<`, `>`, `"`, or `'`, and each `&` in it starts one of
  the five references, and by `unescaped_escaped` reading these back gives the text. By `image_is_no_svg`, no kind that
  counts as an image has the type of an SVG.

What it does not show:

- **How the names and the texts of a request become fields**: which keys the brackets of a name hold, in which order the
  fields stand, and that the number of a key is the one its digits spell. The tests send what a client sends.
- **That nobody can forge a signature.** This rests on HMAC-SHA-256, whose security is no theorem here. The proof shows
  that `verify` lets nothing through but what a key signs.
- That a response sends no other line. The text of the value is proven, and `Headers` of `http_async`, which refuses a
  line break in any value, states no contract. The same holds for a header that the application sets itself.
- **Where a link leads.** The proof speaks of the text of a path, and only the file system knows its links. `send`,
  `send_path`, and `remove` ask it before they open a file, which tests hold and no proof does. Nor does a proof cover
  a folder that changes between that question and the open.
- What the callers make of these functions. No contract says that a request keeps the path that was read for it, or that
  `Files` checks a name by its own `showing_hidden` and hands the file system no path but a checked one. The tests hold
  both.
- **Which of all routes wins.** `Router::build` compiles the routes into a table, sorts those that match one path, and
  finds the collisions. No contract says that the table holds the order that "Routes" names, that it misses no route, or
  that it tells every collision. The tests hold all three.
- **That the page of an error gets every text of it.** The proof starts at the title, the message, the lines of the
  faults, and the detail. What takes them out of an `Error`, and what leaves the detail out without `debug(true)`, has
  no contract, and the tests hold both. Nor does a proof cover a renderer of the application.
- **That a file is whole, or safe to show.** A kind is what the first bytes say, and a file that starts as an image can
  go on as anything.
- What the other readers of a header make of it, such as the address of a client or the boundary of a form with files:
  their results have no contract. Those that read an address of IP, such as the `parse` of a `Network` or an `Origin`,
  are called `#[never_panics]` and not `#[total]`, since `std` does not state that its parser of an address ends.
- That nothing on the way to these readers panics. `http_async` reads the head of a request, its `host` among it, and
  states no contract. Nor does the code here that takes the headers out of a request and joins the readers, such as that
  of `TrustedProxies`, or that compares the host of a request, as `Origin::is_site_of` does.
- That the definitions in `specs/` say what the RFC each of them names says. They follow it, and the tests hold their
  examples.
- Anything of the other functions, which state no contract so far.

One proof looks into a definition of another package. That a signature holds no `&` rests on the alphabet of `base64`,
which has no law for it, so a new version of `base64` can break that proof, though not the code.

## Not here

- No protection against forged forms, and no login: `Cors` and `RequireSignature` take the place of neither. Other
  [packages of rattlevel][packages] bring both, and with a database the rules that ask one, such as whether an address
  is taken.
- No rule by a regular expression, since no package for one is published, none about a time zone, since none knows their
  names, and none about the dimensions of an image. `passes` takes a function for each of them. No format of a date but
  that of a browser, `2026-12-23`, and no change of a value on its way, such as a trim: a handler does that.
- No deadline for a handler, no compression, no ranges or conditional requests, no routes by host, no HTTP/2, and no
  protocol behind an upgrade: "Taking a connection over" says how another package brings one.
- No constraint by a regular expression or a function: a closed set is what lets the table find every collision before
  the first request. What a set cannot say, `Path<T>` or the handler does.

## License

Apache License 2.0, see [LICENSE](LICENSE).

[http_async]: https://rattlebell.com/packages/rattlebell__http_async
[net_async]: https://rattlebell.com/packages/rattlebell__net_async
[serialize]: https://rattlebell.com/packages/rattlebell__serialize
[websocket_async]: https://rattlebell.com/packages/rattlebell__websocket_async
[packages]: https://github.com/rattlebell/rattlevel#the-packages
