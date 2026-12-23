# @rattlebell/rattlevel_http

The HTTP part of the web framework rattlevel: a router, handlers whose arguments come out of the request, middleware,
responses, and one rendering of every error. It turns a `Request` into a `Response` and does no more: it opens no
socket, starts no runtime, and holds no global. The server is that of [`@rattlebell/http_async`][http_async]; the
package `rattlevel_app` of the same repository puts both together.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet. Under 0.x a minor
version may break the API.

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
- **Every fault is told at the start.** `Router::build` gives all of them at once: a bad pattern, two routes that
  answer one request, a handler that asks for a state nobody gave, a name without a route.
- The table has a bound of 65,536 states, and one past it is a fault of the build. Only patterns that cross each other
  come near it, such as 250 of the form `/a/{id}` beside 250 of the form `/{id}/b`.
- `GET` answers `HEAD` too, unless a route for `HEAD` is as specific. A path with routes for other methods alone is a
  405 with `allow`, and `OPTIONS` without a route of its own a 204 with `allow`. `Routes::fallback` answers what no
  route of its group has.
- A path with a broken escape, bytes that are no UTF-8, a control character, a backslash, or a dot segment is a 400 and
  reaches no route.
- Names are types that `route_names!` declares, so a misspelled name does not compile, and a declared one without a
  route is a fault of the build.

## Handlers and extractors

A handler is an async function of up to eight arguments. Each comes out of the request by the trait `Extract`, in their
order, and the first that fails answers the request:

| Argument                                 | Gives                                               | Fails with    |
| ---------------------------------------- | --------------------------------------------------- | ------------- |
| `Path<T>`                                | the parameters: one value, a tuple, or a struct     | 404           |
| `Query<T>`                               | the query as a struct                               | 400, 422      |
| `Form<T>`                                | the fields of a form                                | 400, 415, 422 |
| `Json<T>`                                | the value of a JSON body                            | 400, 415, 422 |
| `Text`, `Bytes`                          | the whole body, of any content type                 | 400           |
| `Multipart`                              | the parts of a form with files, one after the other | 400, 415      |
| `Cookies`, `Headers`                     | what the client sent                                |               |
| `State<T>`                               | a clone of a value the router was given             |               |
| `RequestParts`, `RequestBody`, `Request` | the head, the body as it comes, both                |               |
| `Result<T>` of any of them               | the failure itself, for the handler to answer       |               |

A 400 is what does not read, a 422 what reads and does not fit its type, and a 415 a body of another content type.
Whatever reads the body gives a 413 past its limit and a 408 for a client that is too slow. The limit is 2 MiB, and
`Request::set_body_limit` in a middleware sets another.

What no request of the route can give is a fault of the build: a state the router was not given, a second argument that
reads the body, and a `Path<T>` that asks for a name the pattern lacks or for another count of parameters.

The JSON of a 422 names the field and what is wrong with it, and never its value:

```json
{
  "message": "A value of the request does not fit.",
  "errors": { "items[0].price": ["expected a float, found a text"] }
}
```

The texts of a path, a query, and a form become numbers, bools, lists, and `Option`s as the module `fields` says, which
is public for any other source of texts.

An application writes an extractor of its own by an impl of `Extract`. A middleware puts a value into
`request.extensions_mut()`, and the extractor takes it out: a session or a user reaches a handler the same way as a
parameter of the path.

A handler gives anything that is an `IntoResponse`: a text, `Html`, `Json`, `Redirect`, a `Status`, a `Body` that
streams, `(Status, T)`, a `Response`, or a `Result` of one of them. `Redirect::to` takes a path of the own site and
refuses every text that a browser would take for another; `Redirect::away` names another site on purpose.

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
  `Display` holds a personal value brings that value into the log.
- `Err(Status::NOT_FOUND)?` is a 500, since a `Status` has a `Display` as any error has. Write `Error::of`.

## Middleware

A middleware is an async function from a `Request` and a `Next` to a response, or a struct with parameters that has the
trait `Middleware`. It can change the request before `next.run(request).await` and the response after, or answer itself.

They run in this order, and in the reverse one on the way out: those of `Router::global`, those of each group from the
outside in, those of the route, and in each step in the order they were added. The global ones run before the match, so
they see every request, one for a path without a route too, and `request.route()` is `None` there.

`Dispatcher::wrapped_in` puts one more around everything, the rendering of errors among it. It sees what the client
gets, and beside that the error with its detail and the `RouteMatch`, which is what a log of requests needs.

## What an application has to know

- **A panic ends the process**, with every other request in it. Nothing in Rattle catches one, so no function of this
  package panics on what a request holds, and a handler must not either: no `unwrap` on a value of a request, no index
  without a check. Each fault is an `Err`.
- A value of the state, of the extensions, or of `State<T>` is a plain struct without type parameters. The verified
  build of bell refuses a `Vec<String>` or an `Arc<Pool>` there, so wrap it in a struct. `State<T>` clones it for each
  request, so it holds what is shared behind an `Arc`.
- `request.host()` is what the client wrote. `client_ip`, `scheme`, `host`, and `port` are those of the connection
  until a middleware sets others.
- A body that streams and fails has no response any more, since its status is sent. The server cuts the connection.
- The functions that write routes down are `#[unconfined]`, so a library that offers routes marks its own functions so.
  A program needs no mark.
- `Error`, `Response`, `Request`, `RequestParts`, and `TypeMap` hold bodies, closures, or values of any type, so they
  derive no comparison, and all but `Error` no `Debug`. That of `Error` leaves its members and its extensions out.
  `Cookies` has neither, since a cookie is often the key to a session.

## Not here

- Trusted proxies and hosts, CORS, security headers, URLs from names, signed URLs, and files from a folder are still to
  come in this package.
- Validation, sessions, authentication, and databases are packages of their own, still to come.
- No deadline for a handler, no compression, no ranges or conditional requests, no routes by host, no HTTP/2, and no
  WebSockets.
- No constraint by a regular expression or a function: a closed set is what lets the table find every collision before
  the first request. What a set cannot say, `Path<T>` or the handler does.

## License

Apache License 2.0, see [LICENSE](LICENSE).

[http_async]: https://rattlebell.com/packages/rattlebell__http_async
