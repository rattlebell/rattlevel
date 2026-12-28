# @rattlebell/rattlevel

A web framework for the language Rattle, in one package: routes, forms, a database, logins, and work in the background.
It has no code of its own. It gives on what six core packages hold, sorted by task, so an application lists this one.

An independent framework inspired by Laravel, not affiliated with or endorsed by Laravel.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet. Under 0.x a minor
version may break the API.

This page builds one application from the first route to the first test: a walking club that lists its walks, lets a
member add one, and tells the others by mail. You need to know the web and a little Rust.

1. [Install](#install)
2. [The first route](#the-first-route)
3. [A page](#a-page)
4. [A form with validation](#a-form-with-validation)
5. [A table](#a-table)
6. [A login](#a-login)
7. [A job](#a-job)
8. [A test](#a-test)
9. [Make a part](#make-a-part)
10. [What comes from where](#what-comes-from-where)
11. [The prelude](#the-prelude)
12. [What to know](#what-to-know)

## Install

bell is the package manager of Rattle: it fetches packages and the compiler, and builds and runs the program. This guide
needs bell 0.12.0 or later, and `bell --version` shows yours. bell needs Node.js in a version that
[Install the CLI](https://rattlebell.com/docs/install-the-cli) names. What the compiler needs depends on the machine:

- **Linux on x86-64** runs it directly, with Python, or in Docker where Python is missing or too old.
- **macOS, and Linux on another processor,** run it in Docker, and your program too.

[Where the compiler runs](https://rattlebell.com/docs/building#where-the-compiler-runs) names the versions, and the
machines that cannot build.

```sh
npm install --global rattlebell
mkdir -p club/src
cd club
bell init
```

`bell init` writes `rattlebell.json`, the manifest of a library, whose line `rattle` pins the newest compiler. Make a
program of it by three more lines above that one, and leave the others as they are:

```json
"root": "src/main.rt",
"private": true,
"minimumReleaseAgeExclude": ["rattlebell__*"],
```

- `root` is the file the program starts with. Without it bell looks for `src/lib.rt`.
- `private` keeps the program from being published.
- `minimumReleaseAgeExclude` lifts a hold for the packages of `rattlebell`: bell takes no version that is younger than
  72 hours, so that a bad one is noticed before it reaches you. Without this line the next command fails for that long
  after a release, and names the time from which it works.

Then add the framework:

```sh
bell add @rattlebell/rattlevel
```

It adds `rattlebell__rattlevel` to the `dependencies` of the manifest and writes `rattlebell.lock`, which belongs into
git as the manifest does. If it says that a check at the platform still runs, the version is so new that rattlebell.com
has not proven it yet: [Using a version early][early] says what you can do.

At the end of this page the folder holds these files:

```text
club/
  rattlebell.json    what the program is and needs
  rattlebell.lock    the exact versions of it
  .env               the settings of your machine, never in git
  .rattlebell/       what bell fetched and built, never in git
  src/
    main.rt          the start: settings, services, commands
    pages.rt         two pages
    form.rt          the form of a new walk
    walks.rt         the table of the walks
    members.rt       the members and their login
    news.rt          the mail after a new walk
    checks.rt        the test
```

With the `main.rt` of the next section in place, build and run it. The first build fetches the compiler:

```sh
bell run
```

The program starts in the folder of `rattlebell.json`, so it finds what stands there, such as `.env`. What you write
behind `--` goes to the program, as in `bell run -- migrate` later on. Ctrl+C ends it.

Where the program runs in Docker, bell opens its port at `127.0.0.1` of your machine and writes a line with the address,
so the addresses of this guide are the same there.

For a server, take the file `.rattlebell/build/club`, which `bell run` leaves. It is a program for Linux on x86-64. If
you put it into an image, that one has to hold the certificates of the usual authorities, which the program needs once
it sends mails, and nothing outside of the container reaches the program without `APP_ADDRESS=0.0.0.0:8000`.

## The first route

A route says which function answers which address. That function is a **handler**: it takes what it needs out of the
request as arguments, and what it returns is the response. This is the whole `src/main.rt`:

```rust
#![dialect(Rust)]

//! A walking club: an application with one route.

use rattlebell__rattlevel::app::{config, sockets, Application, Env, FromEnv, ServerAddress};
use rattlebell__rattlevel::prelude::*;
use rattlebell__rattlevel::routing::Router;

sockets!(Listening, Stream);

config! {
    pub struct ClubConfig {
        pub address: ServerAddress,
    }
}

async fn greet(Path(name): Path<String>) -> String {
    format!("Hello, {}!", name)
}

fn define_routes(routes: &mut Routes) {
    routes.get("/hello/{name}", greet);
}

fn build_application() -> Application {
    Application::new(Router::new().routes(define_routes))
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let config = ClubConfig::from_env(&Env::load()?)?;
    build_application().run::<Listening>(config.address.socket())?;
    Ok(())
}
```

`http://localhost:8000/hello/Ada` answers `Hello, Ada!`, and the program writes one line for each request:

```text
2026-12-25T09:04:28.254769205Z INFO  http: request {http.request.method=GET http.route="/hello/{name}" http.response.status_code=200 duration_ms=0.952} trace_id=… span_id=…
```

- **`#![dialect(Rust)]`** is the first line of `main.rt`. It says that the program is written as Rust, and with it each
  file that `main.rt` names by `mod`.
- **`sockets!`** writes two types into your program: `Listening`, which waits for visitors, and `Stream`, a connection.
  You choose the names, and never use the types but to name them.
- **`config!`** declares the settings. `Env::load` reads the variables of the process and, below them, the file `.env`.
  `ServerAddress` is the variable `APP_ADDRESS`, and `127.0.0.1:8000` where it is not set.
- **Every fault of the settings comes at the start, all at once.** With `APP_ADDRESS=localhost` the program ends with
  `APP_ADDRESS: expected an IP address with its port, such as 127.0.0.1:8000`.
- Nothing finds a route by itself. The address of a handler that `define_routes` does not name is a 404.
- Return a `Result` where something can fail, and use `?`. A panic, such as by `unwrap`, ends the whole program, with
  every other request in it.

What else a handler takes and gives is in [`rattlevel_http`][rattlevel_http], and all of `config!` in
[`rattlevel_app`][rattlevel_app].

## A page

A handler that returns `Html` answers with a page. This is `src/pages.rt`, for which `main.rt` gets the line
`mod pages;`:

```rust
use rattlebell__rattlevel::http::Html;
use rattlebell__rattlevel::prelude::*;

/// A whole page. Both texts go into it as they are, so neither may hold what somebody typed.
pub fn page(title: &str, content: &str) -> Html<String> {
    Html(format!(
        "<!doctype html>\n<html lang=\"en\">\n<meta charset=\"utf-8\">\n<title>{}</title>\n<h1>{}</h1>\n{}\n</html>\n",
        title, title, content
    ))
}

async fn show_home() -> Html<String> {
    page("Walking club", "<p><a href=\"/walks\">Our walks</a> and <a href=\"/about\">who we are</a></p>")
}

async fn show_about() -> Html<String> {
    page("Who we are", "<p>We meet each Sunday at nine, whatever the weather.</p>")
}

pub fn define_routes(routes: &mut Routes) {
    routes.get("/", show_home);
    routes.get("/about", show_about);
}
```

The router takes any number of such functions, so `build_application` names this one too:
`Router::new().routes(define_routes).routes(pages::define_routes)`.

**`Html` escapes nothing.** Put a name that somebody typed into it, and they can put a script into your page. So each
such text goes through `escape_html(&name)` first, from `rattlebell__rattlevel::http`. One forgotten call is enough for
the script, so this way is for a page or two.

For more pages add `@rattlebell/rattlevel_view`. Its templates are files, and they escape each value:

```html
<ul>
{% for place in places %}<li>{{ place }}</li>{% endfor %}
</ul>
```

This one is `views/places.html`, and a handler fills it in:

```rust
use rattlebell__rattlevel::prelude::*;
use rattlebell__rattlevel_view::{view_names, View, Views};

view_names! {
    pub views ClubViews {
        PlacesPage = "places";
    }
}

pub async fn read_views() -> Result<Views> {
    Ok(Views::builder().folder("views").names::<ClubViews>().read()?)
}

async fn show_places(views: Views) -> View {
    views.view(PlacesPage).with("places", &vec!["The old mill", "The lake"])
}
```

Its address is one more line of `pages::define_routes`, `routes.get("/places", show_places);`. The application reads the
templates once, at the start, by a line in the chain of `build_application`, for which `main.rt` takes `Services` from
`rattlebell__rattlevel::app`. The next but one section says what such a service is:

```rust
.services(Services::new().single(pages::read_views))
```

A template that a page names and the folder lacks fails that start, not the visit. The same package hands pages to
React or Vue, by Inertia: see [`rattlevel_view`][rattlevel_view].

## A form with validation

What a browser sends can be anything. `input!` declares which fields you take and the rules for each, and a handler gets
the values only where all of them hold. This is `src/form.rt`:

```rust
use rattlebell__rattlevel::http::Html;
use rattlebell__rattlevel::prelude::*;
use rattlebell__rattlevel::validation::FieldErrors;

use crate::pages::page;

input! {
    pub struct NewWalk by Anyone {
        pub title: String = [required => "Give the walk a name.", max_length(80)],
        pub kilometres: i32 = [min(1), max(60)],
    }
}

const WALK_FORM: &str = r#"<form method="post" action="/walks">
<p><label>Name <input name="title"></label></p>
<p><label>Kilometres <input name="kilometres" type="number"></label></p>
<p><button>Add the walk</button></p>
</form>"#;

/// What was wrong with the last form. The texts are those of the rules, so none holds what somebody typed.
pub fn list_errors(errors: &FieldErrors) -> String {
    errors.texts().map(|text| format!("<p>{}</p>\n", text)).collect()
}

pub async fn show_walk_form(errors: FieldErrors) -> Html<String> {
    page("A new walk", &format!("{}{}", list_errors(&errors), WALK_FORM))
}

async fn take_walk(log: Log, Valid(_walk): Valid<NewWalk>) -> Result<Redirect> {
    log.info("a walk came in");
    Ok(Redirect::to("/")?)
}

pub fn define_routes(routes: &mut Routes) {
    routes.get("/walks/new", show_walk_form);
    routes.post("/walks", take_walk);
}
```

`main.rt` gets two lines for it: `mod form;`, and `.routes(form::define_routes)` behind the other two in
`build_application`. Each file from here on needs its `mod` line in `main.rt` too.

- **`by Anyone`** says who may send this input. Leave it out and the input does not compile, so nobody forgets the
  question.
- **A redirect follows the form.** A page as the answer to a `POST` is sent again when the visitor reloads it, and the
  walk with it.
- **Only the fields of the struct reach you.** A request that adds `is_admin=true` adds nothing.
- **The log names the event, and nothing of what was sent.** What somebody typed may be personal, and a log is read by
  many.

A program that asks for JSON gets a wrong field as a 422:

```json
{
  "message": "A value of the request does not fit.",
  "errors": {
    "kilometres": ["This must be at most 60."],
    "title": ["Give the walk a name."]
  }
}
```

A browser gets the same as a page that lists the faults. From the section [A login](#a-login) on, the application has
sessions, and then the browser is led back to the form instead, and `errors` holds the texts. Until then `errors` is
always empty.

The rules, and how to write one, are in [`rattlevel_http`][rattlevel_http].

## A table

The walks have to outlive the program, so they go into a database. Each kind of database has a **driver**, a package of
its own: there is one for PostgreSQL, one for MySQL and MariaDB, and one for SQLite, which needs no server. This club
takes PostgreSQL:

```sh
bell add @rattlebell/rattlevel_postgres
```

### The change of the schema

A **migration** is one change of the tables, written as code. Each database remembers which ones it has had, so the same
command brings yours, that of a colleague, and that of the server to the same tables. This begins `src/walks.rt`:

```rust
use rattlebell__rattlevel::database::migrations::{Migration, Steps};
use rattlebell__rattlevel::http::Json;
use rattlebell__rattlevel::prelude::*;
use rattlebell__rattlevel::query::schema::{create, drop, id, integer, string};

use crate::form::{show_walk_form, NewWalk};

fn create_walks(steps: &mut Steps) {
    steps.change(create("walks").add(id("id")).add(string("title", 80)).add(integer("kilometres")));
}

fn drop_walks(steps: &mut Steps) {
    steps.change(drop("walks"));
}

pub fn migrations() -> Vec<Migration> {
    vec![Migration::new("2026_12_25_create_walks", create_walks, drop_walks)]
}
```

A migration that ran anywhere is never changed: its name is remembered, so a change of its code does nothing there.
Write a new one, at the end of the list.

### The model

A **model** is a struct for the rows of a table. The derive writes a function for each column, such as `Walk::title()`,
so a column you misspell does not compile:

```rust
#[derive(Debug, Clone, Model)]
#[database(table = "walks")]
pub struct Walk {
    #[database(key)]
    pub id: i64,
    pub title: String,
    pub kilometres: i32,
}

/// A walk as a client sees it.
#[derive(Serialize)]
struct ShownWalk {
    title: String,
    kilometres: i32,
}

pub async fn list_walks(Service(database): Service<Database>) -> Result<Json<Vec<ShownWalk>>> {
    let walks = Walk::query().order_by(Walk::title()).limit(100).all(&database).await?;
    Ok(Json(walks.into_iter().map(|walk| ShownWalk { title: walk.title, kilometres: walk.kilometres }).collect()))
}

pub async fn add_walk(Service(database): Service<Database>, Valid(walk): Valid<NewWalk>) -> Result<Redirect> {
    Walk::create(&database, [Walk::title().set(walk.title), Walk::kilometres().set(walk.kilometres)]).await?;
    Ok(Redirect::to("/walks")?)
}

pub fn define_routes(routes: &mut Routes) {
    routes.get("/walks", list_walks);
    routes.get("/walks/new", show_walk_form);
    routes.post("/walks", add_walk);
}
```

- The list goes out as JSON, since the titles are what somebody typed. A template shows them as a page.
- `ShownWalk` is a struct of its own, so a column you add later, such as a phone number, is not public by accident.
- In `main.rt`, `.routes(walks::define_routes)` takes the place of `.routes(form::define_routes)`. Name both and the
  start fails with `the routes "/walks" and "/walks" answer the same requests`. `take_walk` and `define_routes` of
  `form.rt` have done their work, so take them out.

### The connections as a service

A connection takes time to open, so the application keeps a few and lends them out. Such a thing, which is made once
and used by many handlers, is a **service**. You say how it is made, and whoever needs it asks for it by its type: a
function that makes a service as an argument, a handler by `Service<…>`.

In `main.rt` the driver needs a connector, which opens connections as `Listening` waits for them:

```rust
sockets!(Listening, Stream);
connector!(Connecting, Stream);
```

`ClubConfig` gets one more line, which reads the variable `DATABASE_URL`:

```rust
pub database: PostgresConfig,
```

Then come the function that opens the connections, and the list of the migrations:

```rust
async fn open_databases(config: PostgresConfig, handle: Handle, log: Log) -> Result<Databases> {
    Ok(Databases::open(&handle, &log, DatabaseSettings::new(config.connection(&handle, Connecting)))?)
}

fn migrations() -> Vec<Migration> {
    walks::migrations()
}
```

`build_application` takes `config: &ClubConfig` now, and three more lines at the end of its chain:

```rust
.services(Services::new().value(config.database.clone()).single(open_databases).scoped(Database::for_request))
.commands(migrations::commands(migrations, Vec::new))
.on_stop(Databases::close)
```

- `value` hands over what is there already, `single` makes a service once, and `scoped` makes one for each request.
- `migrations::commands` of the framework gives the program the command `migrate` and those beside it. It takes your
  function `migrations`, and a second one that lists the **seeders**, which fill tables with rows to begin with. The
  club has none, and `Vec::new` gives the empty list.
- `on_stop` names what runs when the program stops. `Databases::close` waits for what still runs, and closes the
  connections.

The program has two things to do now, serve and migrate, so `main` calls `main` of the application in the place of
`run`. It looks at the first word after the name of the program:

```rust
fn main() -> Result<ExitCode, Box<dyn std::error::Error>> {
    let config = ClubConfig::from_env(&Env::load()?)?;
    Ok(build_application(&config).main::<Listening>(config.address.socket()))
}
```

What these blocks name comes from here:

```rust
use std::process::ExitCode;

use rattlebell__rattlevel::app::{
    config, connector, sockets, Application, Env, FromEnv, Handle, ServerAddress, Services,
};
```

```rust
use rattlebell__rattlevel::database::migrations::{self, Migration};
use rattlebell__rattlevel::database::{DatabaseSettings, Databases};
```

```rust
use rattlebell__rattlevel_postgres::PostgresConfig;
```

Put the address of the database into `.env`, with your password in the place of the `…`, then run the command and the
server:

```text
DATABASE_URL=postgresql://club:…@localhost/club
```

```sh
bell run -- migrate
bell run
```

`migrate` shows each migration that ran. `migrate:status` shows where each one stands, and `migrate:rollback` takes back
the last ones.

Two commands are there without a line of yours. `bell run -- route:list` shows every address of the program with the
middleware around it, also while the database is down. `bell run -- cache:clear` empties the cache, once the program has
one.

Where the program runs in Docker, `localhost` is the container itself. For a database on your machine write
`host.docker.internal` in its place there, and `DATABASE_TLS=disable` on a line of its own, since the driver asks each
host but `localhost` for TLS.

What goes wrong the first time:

| You see                                                                                  | Because                                                                              |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `DATABASE_URL: not set`                                                                  | no line of `.env` names it, or that file does not stand beside `rattlebell.json`     |
| `the application has faults:`, and below it a line with `nobody registered`              | a service is asked for, and no line of `.services` makes it                          |
| the server starts, and `/walks` is a 500 whose line in the log says `gave no connection` | the database is down: the first query connects, not the start                        |
| a 500 whose line in the log names `42P01`, the code of a missing table                   | `migrate` did not run on this database: `migrate:status` shows what is still pending |

The visitor of a 500 sees `Internal Server Error` alone. The cause stands in the log.

Queries, relations between models, and transactions are in [`rattlevel_database`][rattlevel_database].

## A login

HTTP forgets a visitor after each request. A **session** remembers them: the browser keeps a cookie with a random text,
and the server knows whose it is. Here everybody sees the walks, and members alone add one.

### The members

The framework brings no table of users, so you write one, and say by which column somebody signs in. This begins
`src/members.rt`:

```rust
use rattlebell__rattlevel::app::{Secret, Services};
use rattlebell__rattlevel::auth::{sign_in_name, users, AppKeys, Auth, Credentials, Passwords, Records, SignedIn};
use rattlebell__rattlevel::cache::RateLimiter;
use rattlebell__rattlevel::database::migrations::{Migration, Steps};
use rattlebell__rattlevel::database::rules::{refuse_taken, unique};
use rattlebell__rattlevel::http::Html;
use rattlebell__rattlevel::prelude::*;
use rattlebell__rattlevel::query::schema::{create, drop, id, string, text, unique as unique_index};
use rattlebell__rattlevel::validation::FieldErrors;
```

From your own files it takes `form::list_errors` and `pages::page`.

```rust
fn create_members(steps: &mut Steps) {
    let members = create("members")
        .add(id("id"))
        .add(string("email", 254))
        .add(text("password_hash").nullable())
        .add(string("stamp", 80))
        .add(unique_index("email"));
    steps.change(members);
}

fn drop_members(steps: &mut Steps) {
    steps.change(drop("members"));
}

pub fn migrations() -> Vec<Migration> {
    vec![Migration::new("2026_12_25_create_members", create_members, drop_members)]
}

#[derive(Clone, Model)]
#[database(table = "members")]
pub struct Member {
    #[database(key)]
    pub id: i64,
    pub email: String,
    pub password_hash: Option<String>,
    pub stamp: String,
}

users! { pub struct Members of Member by email; }
```

- **`users!`** writes the service `Members`, which finds a member by the key or, for the sign in, by the `email`. The
  struct needs the fields `password_hash` and `stamp` under these names, or the program does not compile.
- The name that somebody types at the sign in is looked up by its `sign_in_name`: in small letters, and without the
  blanks around it. So the column behind `by` holds that form too, which `join_club` below writes. A name that is
  stored as it was typed may never be found again.
- The table holds a **hash** of the password, from which nobody gets the password back.
- The **stamp** is a random text beside it. Each session remembers the stamp it began with, so a new one signs the
  member out everywhere. A new password brings a new stamp.
- Of two changes of a password at once, one is written and the other is not, so neither undoes half of the other.
- A member whose row is gone is signed out with the next request.

### The services and the key

```rust
pub fn services(keys: &AppKeys) -> Services {
    Services::new()
        .value(keys.clone())
        .value(Records::in_memory())
        .single(Passwords::start)
        .single(RateLimiter::in_memory)
        .single(Members::open)
}
```

- `Records::in_memory()` keeps the sessions in the program, so a restart signs everybody out. Several programs side by
  side need one place for them: [`rattlevel_redis`][rattlevel_redis] has it.
- The `RateLimiter` slows down whoever tries passwords. This one counts in the program too.
- The **key of the application** protects what the application hands to a browser. Whoever has it can forge that, so it
  stands in `.env` and never in git.

`ClubConfig` reads it from the variable `APP_KEY`, by a type that `main.rt` takes from `rattlebell__rattlevel::auth`:

```rust
pub keys: AppKeys,
```

`auth::commands` gives the command `make-key`, which makes the key. It cannot need the key, so `main` asks for it before
it reads the settings:

```rust
fn lone_commands() -> Commands {
    auth::commands().add("test", "Checks the application.", checks::check)
}

fn main() -> Result<ExitCode, Box<dyn Error>> {
    if let Some(code) = lone_commands().run_alone() {
        return Ok(code);
    }
    let config = ClubConfig::from_env(&Env::load()?)?;
    Ok(build_application(&config).main::<Listening>(config.address.socket()))
}
```

Leave the `.add(…)` of `test` out until [A test](#a-test). `Error` is `std::error::Error` here, in the place of the one
of the prelude, by the line `use std::error::Error;`, and `Commands` comes from `rattlebell__rattlevel::console`. Once
the routes below stand too, make the key:

```sh
bell run -- make-key
```

Put the line that begins with `APP_KEY=` into `.env`, on a line of its own. Without it every other command ends with
`APP_KEY: not set`. Make it once: another key signs everybody out, unless the old one goes into `APP_PREVIOUS_KEYS`.

### The forms and the routes

```rust
input! {
    struct Joining by Anyone {
        email: String = [required, email, max_length(254)] then [unique(Member::email())],
        password: Secret<String> = [required, min_length(12)],
    }
}

input! {
    struct SigningIn by Anyone {
        email: String = [required],
        password: Secret<String> = [required],
    }
}

/// The form for both, which goes to the address of its page.
const LOGIN_FORM: &str = r#"<form method="post">
<p><label>Email <input name="email" type="email"></label></p>
<p><label>Password <input name="password" type="password"></label></p>
<p><button>Go on</button></p>
</form>"#;

async fn show_joining(errors: FieldErrors) -> Html<String> {
    page("Join the club", &format!("{}{}", list_errors(&errors), LOGIN_FORM))
}

async fn show_signing_in(errors: FieldErrors) -> Html<String> {
    page("Sign in", &format!("{}{}", list_errors(&errors), LOGIN_FORM))
}

async fn join_club(
    auth: Auth<Members>,
    Service(database): Service<Database>,
    Service(passwords): Service<Passwords>,
    Valid(form): Valid<Joining>,
) -> Result<Redirect> {
    let credentials = Credentials::begin(Some(passwords.hash(form.password.expose()).await?))?;
    let row = [
        Member::email().set(sign_in_name(&form.email)),
        Member::password_hash().set(credentials.stored_hash()),
        Member::stamp().set(credentials.stamp().as_str()),
    ];
    let created = Member::create(&database, row).await;
    let member = created.map_err(|error| refuse_taken(error, "members_email_unique", "email"))?;
    auth.sign_in(&member).await?;
    auth.intended_or("/walks/new")
}

async fn sign_in(auth: Auth<Members>, Valid(form): Valid<SigningIn>) -> Result<Redirect> {
    auth.attempt(&form.email, form.password.expose()).await?;
    auth.intended_or("/walks/new")
}

async fn sign_out(auth: Auth<Members>) -> Result<Redirect> {
    auth.sign_out().await?;
    Ok(Redirect::to("/")?)
}

async fn show_me(SignedIn(member): SignedIn<Member>) -> String {
    format!("You are signed in as {}.", member.email)
}

pub fn define_routes(routes: &mut Routes) {
    routes.get("/join", show_joining);
    routes.post("/join", join_club);
    routes.get("/sign-in", show_signing_in);
    routes.post("/sign-in", sign_in);
    routes.post("/sign-out", sign_out);
    routes.get("/me", show_me);
}
```

- The rules behind `then` run once the others hold. `unique` asks the table whether somebody has the address already.
- `refuse_taken` stands beside `unique` because the rule may miss an address that is taken: two who join with it at
  once both pass, and so may somebody who types it with capitals, since the rule compares the text as it was typed. The
  index of the table, whose name is `members_email_unique`, then refuses the second one, who gets the answer of the
  rule and no 500.
- `Secret` keeps the password out of the log, and `expose` hands it over.
- `intended_or` leads back to the page that asked for the sign in, and else to its argument.
- `SignedIn<Member>` as an argument is the member. A guest gets a 401 there.

These are the pages of the account alone. `main.rt` puts them together with the walks:

```rust
fn define_club(routes: &mut Routes) {
    routes.middleware(Sessions::in_records()).middleware(Csrf::new()).middleware(<Guard<Members>>::by_session());
    members::define_routes(routes);
    routes.get("/walks", list_walks);
    routes.group(|signed_in| {
        signed_in.middleware(Authorize::signed_in_or_to("/sign-in"));
        signed_in.get("/walks/new", show_walk_form);
        signed_in.post("/walks", add_walk);
    });
}
```

- A **middleware** runs before the handlers of its routes. `Sessions` finds the session, `Csrf` refuses a form that a
  page of another site sent, and `Guard` finds the member. They stand in this order, since each needs the one before.
- The **group** has a middleware of its own, which leads a guest to `/sign-in`.
- These routes stand in `main.rt` because a module that others use names nothing of theirs: `news.rt` will use
  `members.rt`, and so none of the two files needs the other in turn.

`main.rt` takes `Members` from your `members.rt`, `show_walk_form` from `form.rt`, and `add_walk` and `list_walks` from
`walks.rt`. The rest comes from here:

```rust
use std::time::Duration;
```

```rust
use rattlebell__rattlevel::auth::{self, remove_ended_records, AppKeys, Authorize, Csrf, Guard, Sessions};
```

`define_club` takes the place of `walks::define_routes`, which names the same addresses, so take that one out, and
`show_walk_form` out of the `use` line of `walks.rt`. The greeting of the first section goes too, with its
`define_routes`:

```rust
Application::new(Router::new().routes(pages::define_routes).routes(define_club))
```

Two more lines go to the end of the chain:

```rust
.services(members::services(&config.keys))
.every("ended records", Duration::from_secs(600), remove_ended_records)
```

`every` runs a function again and again beside the server. This one forgets the sessions that are over.

And the list of the migrations grows by those of the members. The function `migrations` begins with these two lines now,
and gives the list by a last line, `migrations`:

```rust
let mut migrations = walks::migrations();
migrations.extend(members::migrations());
```

Then make the key as above, and run `migrate` again.

What goes wrong the first time:

- **You sign in and are a guest again.** The browser sends the cookie of a session over HTTPS or to `localhost` alone.
  Open `http://localhost:8000`, not the address of your machine in the network. For another address without HTTPS,
  `rattlevel_auth` has a policy of its own.
- **A form gives a 403 from `curl` or a test.** `Csrf` reads the header `sec-fetch-site`, which every browser sends and
  they do not. Send `sec-fetch-site: same-origin` with it.

New passwords by mail, tokens for programs, and rights are in [`rattlevel_auth`][rattlevel_auth].

## A job

A mail takes a second, and a club has many members. Nobody should wait for that behind a form. A **job** is work for
later: the handler writes down what is to be done, and a **worker** does it.

```sh
bell add @rattlebell/rattlevel_mail
```

This is `src/news.rt`. From your own files it takes `form::NewWalk`, `members::Member`, and `walks::Walk`:

```rust
use rattlebell__rattlevel::app::Services;
use rattlebell__rattlevel::database::Databases;
use rattlebell__rattlevel::prelude::*;
use rattlebell__rattlevel::queue::{DatabaseQueue, Dispatch, Job, Jobs, Queue, QueueSettings, Worker, WorkerSettings};
```

```rust
use rattlebell__rattlevel_mail::{Address, MailTemplates, Mailable, Mailer, Message};
```

```rust
#[derive(Serialize, Deserialize)]
pub struct TellMember {
    pub walk: i64,
    pub member: i64,
}

impl Job for TellMember {
    const NAME: &'static str = "tell-member";
}

pub struct WalkMail {
    id: String,
    to: Address,
    title: String,
}

impl Mailable for WalkMail {
    fn message(&self, _templates: &MailTemplates) -> Result<Message> {
        let text = format!("There is a new walk: {}.", self.title);
        Ok(Message::new("A new walk").id(&self.id).to(self.to.clone()).text(&text))
    }
}

async fn tell_member(job: TellMember, databases: Databases, mailer: Mailer) -> Result<()> {
    let database = databases.database();
    let Some(walk) = Walk::find(&database, job.walk).await? else { return Ok(()) };
    let Some(member) = Member::find(&database, job.member).await? else { return Ok(()) };
    let id = format!("walk-{}-{}", job.walk, job.member);
    mailer.send(&WalkMail { id, to: Address::parse(&member.email)?, title: walk.title }).await?;
    Ok(())
}
```

That is the job and what it does. The rest of the file says who runs it, and adds a walk together with its jobs:

```rust
pub fn jobs() -> Jobs {
    Jobs::new().on(tell_member)
}

async fn open_queue(databases: Databases) -> Result<Queue> {
    Ok(Queue::open(QueueSettings::new(DatabaseQueue::new(databases)))?)
}

pub fn services() -> Services {
    Services::new().value(jobs()).value(WorkerSettings::new()).single(open_queue).single(Worker::open)
}

pub async fn add_walk(
    Service(database): Service<Database>,
    Service(queue): Service<Queue>,
    Valid(walk): Valid<NewWalk>,
) -> Result<Redirect> {
    database
        .transaction(|database| async move {
            let row = [Walk::title().set(walk.title), Walk::kilometres().set(walk.kilometres)];
            let walk = Walk::create(&database, row).await?.id;
            let members = Member::query().column(&database, Member::id()).await?;
            let jobs = members.into_iter().map(|member| Dispatch::of(TellMember { walk, member })).collect();
            queue.with(&database).dispatch_all(jobs).await
        })
        .await?;
    Ok(Redirect::to("/walks")?)
}
```

- **A job may run twice.** A worker can die after the mail went out and before it wrote that down, and then the job
  comes again. So the mail has an `id` that is the same each time. A provider that knows such ids, as Resend does, sends
  nothing the second time.
- **A job holds ids, not rows.** It runs later, and by then the walk may have another name or be gone. A walk that is
  gone needs no mail, so that is an `Ok`. An `Err` would bring the job back again and again.
- **One job for each mail.** One job for all of them would begin from the first member again when the tenth mail fails.
- **`transaction`** makes the walk and its jobs one step: both stand in the database, or neither does.

`main.rt` takes `add_walk` from `news.rt` from now on, which is a change of its `use` line, and the one of `walks.rt`
can go. The mailer is a service too, whose settings are one more line of `ClubConfig`:

```rust
pub mail: MailConfig,
```

```rust
async fn open_mailer(config: MailConfig, handle: Handle, log: Log) -> Result<Mailer> {
    let client = Client::new(&handle, Connecting, Settings::default())?;
    let templates = MailTemplates::new(config.brand(), &[])?;
    Ok(config.mailers(&client, &log, templates).build(&log)?)
}
```

`main.rt` names these, of which it has the `Router` already:

```rust
use rattlebell__rattlevel::queue;
use rattlebell__rattlevel::routing::Router;
use rattlebell__rattlevel_mail::rattlebell__http_client_async::{Client, Settings};
use rattlebell__rattlevel_mail::{MailConfig, MailTemplates, Mailer};
```

And three more lines go to the end of the chain:

```rust
.services(Services::new().value(config.mail.clone()).single(open_mailer))
.services(news::services())
.commands(queue::commands(&news::jobs()))
```

The jobs wait in tables of the database, which bring their own migrations. So `migrations` gets a last line before it
gives the list, and `migrate` has to run again:

```rust
migrations.extend(queue::migrations());
```

Two more variables go into `.env`. With `APP_ENV=local` a mail goes into the log and to nobody:

```text
APP_ENV=local
MAIL_FROM=Walking club <club@example.com>
```

The worker is a command of the same program, in a second terminal beside the server:

```sh
bell run -- queue:work
```

- **No mail comes, and nothing fails?** Then no worker runs. The jobs wait until one does.
- To have one program do both, add `.on_start(queue::work_beside_server)` to the chain of `build_application`.
- `MAIL_MAILER: not set` ends a program that is not told `APP_ENV=local`, since on a server a mail has to go somewhere:
  name the provider there. [`rattlevel_mail`][rattlevel_mail] says how, and has templates for mails.

What fails is tried again, and what fails for good is kept: `queue:failed` shows it. Chains of jobs, a schedule, and
workflows are in [`rattlevel_queue`][rattlevel_queue].

## A test

A test asks the application as a browser would, without a server, a database, or a provider of mail. bell runs no
`#[test]` functions, so the test is a command of the program, which ends at the first assertion that does not hold. This
is `src/checks.rt`:

```rust
use std::io::sink;
```

```rust
use rattlebell__rattlevel::database::driver::Answer;
use rattlebell__rattlevel::database::{ConnectionSettings, DatabaseSettings, Databases};
use rattlebell__rattlevel::log::Logger;
use rattlebell__rattlevel::prelude::*;
use rattlebell__rattlevel::query::{Dialect, Value};
use rattlebell__rattlevel::queue::{MemoryQueue, Queue, QueueSettings};
use rattlebell__rattlevel::testing::{Client, FakeDriver};
use rattlebell__rattlevel_mail::{Address, Mailers, Outbox};
```

It also takes `Application`, `Env`, `FromEnv`, and `Handle` from `rattlebell__rattlevel::app`, and from your own files
`news::{TellMember, WalkMail}`, `build_application`, and `ClubConfig`.

```rust
pub async fn check(handle: Handle) -> Result<()> {
    check_list(&handle).await?;
    check_mail(&handle).await
}

/// The application of the club, whose database is the driver.
fn build_with(handle: &Handle, driver: &FakeDriver) -> Result<Application> {
    let variables = [
        ("APP_ENV", "testing"),
        ("APP_KEY", "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"),
        ("DATABASE_URL", "postgresql://club@localhost/club"),
        ("MAIL_FROM", "club@example.com"),
    ];
    let config = ClubConfig::from_env(&Env::of(variables))?;
    let settings = DatabaseSettings::new(ConnectionSettings::new(driver.clone()));
    let databases = Databases::open(handle, &Logger::to(sink()).log(), settings)?;
    Ok(build_application(&config).replace(databases))
}

fn answer_walk() -> Result<Answer> {
    let row = vec![Value::BigInt(7), Value::Text("Round the lake".to_string()), Value::Int(12)];
    Ok(Answer::of_rows(&["id", "title", "kilometres"], vec![row])?)
}

async fn check_list(handle: &Handle) -> Result<()> {
    let driver = FakeDriver::new(Dialect::Postgres);
    driver.reply(Ok(answer_walk()?));
    let started = build_with(handle, &driver)?.start(handle).await?;
    let client = Client::new(started.dispatcher().clone());

    let reply = client.get("/walks").await?;
    assert_eq!(reply.status(), Status::OK);
    assert!(reply.text()?.contains("Round the lake"));
    Ok(started.stop().await?)
}

async fn check_mail(handle: &Handle) -> Result<()> {
    let queue = Queue::open(QueueSettings::new(MemoryQueue::new()))?;
    queue.dispatch(TellMember { walk: 7, member: 1 }).await?;
    let outbox = Outbox::new();
    let mailers = Mailers::new("test").with("test", outbox.clone()).from(Address::parse("club@example.com")?);
    let mailer = mailers.build(&Logger::to(sink()).log())?;

    let driver = FakeDriver::new(Dialect::Postgres);
    driver.reply(Ok(answer_walk()?));
    let texts = ["ada@example.com", "a hash", "a stamp"].map(|text| Value::Text(text.to_string()));
    let member = [vec![Value::BigInt(1)], texts.to_vec()].concat();
    driver.reply(Ok(Answer::of_rows(&["id", "email", "password_hash", "stamp"], vec![member])?));

    let application = build_with(handle, &driver)?.replace(queue).replace(mailer);
    let ran = application.command(handle, &["queue:work", "--until-empty"], &[]).await;
    assert_eq!((ran.code(), ran.output()), (0, "1 done, 0 to come again, 0 failed\n"));
    assert_eq!(outbox.sent().of::<WalkMail>().to("ada@example.com").with_text("Round the lake").count(), 1);
    Ok(())
}
```

`main.rt` gets `mod checks;`, and `lone_commands` its `.add(…)` of `test`. Then run the test:

```sh
bell run -- test
```

- **`Client`** hands a request to the application and gets the response. No port is opened.
- **`FakeDriver`** is a database that answers what you told it, in this order. A query it has no answer for is an error,
  so tell it one for each. It does not read the SQL: whether PostgreSQL takes a query shows on PostgreSQL alone.
- **`replace`** puts a service of the test in the place of the real one. All others stay, so the test runs what the
  server runs.
- **`MemoryQueue`** and **`Outbox`** hold the jobs and the mails, for the test to look at.
- `run_alone` in `main` runs `test` before it reads the settings, so the test needs no `.env`. It names its own, and has
  to name each that has no default: a new line in `ClubConfig` may need one here.
- **A job that "is to come again"** failed in the test. A reply that lacks a column of the model is the usual cause.

A row of a fake answer has the columns of the model, all of them. A test that signs in asks through a `Browser`, which
`Browser::new(&client)` gives: it keeps the cookies, and sends the header that `Csrf` reads. [`examples/tour`][tour]
does so for every page and form of this club.

## Make a part

The parts of this guide have forms that come back in each application. The command `make` writes the file of one, which
compiles as it stands. It is in this package, and needs bell 0.12.0 or later:

```sh
bell run rattlevel make handler Walk
```

```text
Wrote src/walk_handlers.rt

Nothing is found by itself, so add these lines:

In src/main.rt, beside the other `mod` lines:
    mod walk_handlers;

On the router, beside its other `.routes(…)`:
    .routes(crate::walk_handlers::define_routes)

Read on: https://rattlebell.com/packages/rattlebell__rattlevel#user-content-the-first-route
```

With this entry in `rattlebell.json` the call is `bell run make handler Walk`:

```json
"scripts": { "make": "bell run rattlevel make" }
```

**It writes one new file, and changes none that stands.** Your lists stand where you put them, and who may reach a
route is for you to say. So `make` prints each line with its place, and you put it there. Until then the new file does
nothing.

| Kind         | Such as              | Writes                                                                         |
| ------------ | -------------------- | ------------------------------------------------------------------------------ |
| `model`      | `Walk`               | `src/walks.rt`, a struct for the rows of a table; `--migration` adds the table |
| `migration`  | `add_level_to_walks` | `src/add_level_to_walks.rt`, a change of the schema with its way back          |
| `seeder`     | `Walk`               | `src/walk_seeder.rt`, rows to begin with                                       |
| `handler`    | `Walk`               | `src/walk_handlers.rt`, a page with its route                                  |
| `form`       | `NewWalk`            | `src/new_walk.rt`, an input with its rules, its page, and its routes           |
| `middleware` | `RequireToken`       | `src/require_token.rt`, what runs around the handlers of its routes            |
| `policy`     | `Walk --user Member` | `src/walk_policy.rt`, who may do what with a model: nobody, until you say so   |
| `job`        | `TellMember`         | `src/tell_member.rt`, work for later, and what does it                         |
| `event`      | `WalkAdded`          | `src/walk_added.rt`, what happened, with a function that hears of it           |
| `mail`       | `WalkMail`           | `src/walk_mail.rt`, a mail, for which you add `@rattlebell/rattlevel_mail`     |
| `command`    | `SendReminders`      | `src/send_reminders.rt`, a command of the program with its options             |
| `test`       | `Walk`               | `src/walk_checks.rt`, a test that asks the application                         |

- `bell run make` alone lists the kinds.
- A name is `NewWalk` or `new_walk`, whichever you like: the type and the file follow from it.
- **A migration sorts behind those that stand.** Its name begins with the time, as in
  `2026_12_25_090428_create_walks`, or with a later one where a migration below `src/` has that already.
  `create_<table>` and `add_<column>_to_<table>` get their steps written. With any other name you write them.
- **A file that stands stays as it is.** `make` ends with an error that names it, and writes nothing.
- `--json` prints the file and the lines as JSON, for a tool.

## What comes from where

Each module holds what one task needs, whichever package it comes from:

| Module       | What it is for                                                                             | Read on in                                                                    |
| ------------ | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `prelude`    | what nearly every file with handlers names                                                 | [below](#the-prelude)                                                         |
| `routing`    | which function answers which address, the middleware around it, and the URLs               | [`rattlevel_http`][rattlevel_http]                                            |
| `http`       | requests and responses: `Html`, `Json`, files, uploads, errors                             | [`rattlevel_http`][rattlevel_http]                                            |
| `validation` | `input!`, its rules, and the errors of a form                                              | [`rattlevel_http`][rattlevel_http]                                            |
| `app`        | the application from its settings to its stop, the services, the sockets                   | [`rattlevel_app`][rattlevel_app]                                              |
| `log`        | what the application writes about itself, and traces                                       | [`rattlevel_app`][rattlevel_app]                                              |
| `cache`      | what it keeps for a while, rate limits, locks                                              | [`rattlevel_app`][rattlevel_app]                                              |
| `events`     | what happened, and the functions that hear of it                                           | [`rattlevel_app`][rattlevel_app]                                              |
| `console`    | the commands of the program                                                                | [`rattlevel_app`][rattlevel_app]                                              |
| `database`   | connections, transactions, migrations, and rules of a form that ask a table                | [`rattlevel_database`][rattlevel_database]                                    |
| `models`     | rows as structs, the relations between them, factories, search                             | [`rattlevel_database`][rattlevel_database]                                    |
| `query`      | statements and the schema, for what a model does not say                                   | [`rattlevel_query`][rattlevel_query]                                          |
| `auth`       | sessions, passwords, tokens, rights                                                        | [`rattlevel_auth`][rattlevel_auth]                                            |
| `queue`      | jobs, the worker, a schedule, and workflows: work of several steps that outlives a restart | [`rattlevel_queue`][rattlevel_queue]                                          |
| `testing`    | the `Client`, the `Browser`, and what stands in for a database or a clock                  | [`rattlevel_http`][rattlevel_http], [`rattlevel_database`][rattlevel_database] |

What only some applications need is a package beside this one:

| Package                                      | What it adds                                                            |
| -------------------------------------------- | ----------------------------------------------------------------------- |
| [`rattlevel_postgres`][rattlevel_postgres]   | the driver of PostgreSQL                                                |
| [`rattlevel_mysql`][rattlevel_mysql]         | the driver of MySQL and MariaDB                                         |
| [`rattlevel_sqlite`][rattlevel_sqlite]       | the driver of SQLite                                                    |
| [`rattlevel_redis`][rattlevel_redis]         | cache, locks, rate limits, sessions, jobs, and a relay between programs |
| [`rattlevel_mail`][rattlevel_mail]           | mail, through Resend or Amazon SES                                      |
| [`rattlevel_view`][rattlevel_view]           | templates, the assets of Vite, and pages in React or Vue by Inertia     |
| [`rattlevel_broadcast`][rattlevel_broadcast] | messages from the server to open pages                                  |

You add each of them in the same steps, as the club did with PostgreSQL and mail:

1. `bell add @rattlebell/<name>` puts it into the manifest.
2. `use rattlebell__<name>::…` names its types. They are not in the modules above.
3. Its settings are one line in `config!`, such as `pub mail: MailConfig`, and its README lists their variables.
4. What talks to a server takes the `Connecting` of `connector!`. For MySQL and Redis you add one line behind that,
   `mysql_connector!(Connecting);` and `redis_connector!(Connecting);`.
5. A function makes its service, and `.services(…)` registers it.

## The prelude

`use rattlebell__rattlevel::prelude::*;` brings these names:

| Names                                                                 | For                            |
| --------------------------------------------------------------------- | ------------------------------ |
| `Routes`, `Path`, `Request`, `Response`, `Redirect`, `Status`, `Urls` | what a handler takes and gives |
| `Result`, `Error`                                                     | what fails, with its status    |
| `input!`, `Valid`, `Anyone`                                           | what a client sends            |
| `Service`, `Log`                                                      | what the application provides  |
| `Database`, `Model`                                                   | the tables                     |
| `Serialize`, `Deserialize`                                            | values as JSON, and back       |

The rule: a name stands here when nearly every file with handlers needs it and it has one meaning. What `main.rt` alone
names is in `app` and `routing`. A name that means two things is in no prelude, such as `Json`, which is a body in
`http` and a column in `query`, so its path says which one you mean.

`Result<T>` is one with the `Error` of the framework, and `Result<T, E>` is that of the standard library. So the
prelude is no hindrance in a file that uses both.

## What to know

- **You do not list `beasync` or `serialize`.** `beasync` runs the async functions, and `serialize` turns values into
  JSON. Both come through this package. `sockets!`, `connector!`, `input!`, and the derives write code into your program
  that names these packages, and they reach them through their own crate, by `$crate`. If you need `beasync` itself, to
  sleep or to wait, it is `app::beasync`.
- **The core packages come with this one.** It names the versions of the six that fit it, so there is nothing to match.
  Do not list one of the six beside it: in another version its types are other types, and the compiler says that a
  `Database` is no `Database`.
- **A package beside this one names the core packages too.** When you raise this one, raise each of them that has a
  newer version.
- **MySQL is not reachable over TLS yet**, and a driver asks each host but `localhost` for TLS. For a MySQL on another
  machine take a network that encrypts by itself. There, and from a container to your machine, set
  `DATABASE_TLS=disable` and `DATABASE_SERVER_KEY`, as "TLS" in [`rattlevel_mysql`][rattlevel_mysql] says. MariaDB is
  reachable over TLS, and so is PostgreSQL from version 18 on.
- **`bell check`, the verified build, can accept less than `bell build`.** A program that passes its tests can be
  refused or stay undecided there, and the message names a place that is not always the cause.
  ["The verified build"][verified build] lists the forms that we know, each with its way out, and says which compiler
  they were found with. A newer one can accept more. The proof of a whole application takes memory, some 10 GB for
  [`examples/toolshed`][toolshed] with `rattle-foundation@0.1.0-preview.4`.

[`examples/tour`][tour] is this club as a program, a file for each section, with its test. `examples/toolshed` is a
whole application, with a frontend in React, mails, uploads, and changes that reach open pages.

## License

Apache License 2.0, see [LICENSE](LICENSE).

[early]: https://github.com/rattlebell/rattlevel#using-a-version-early
[rattlevel_app]: https://rattlebell.com/packages/rattlebell__rattlevel_app
[rattlevel_auth]: https://rattlebell.com/packages/rattlebell__rattlevel_auth
[rattlevel_broadcast]: https://rattlebell.com/packages/rattlebell__rattlevel_broadcast
[rattlevel_database]: https://rattlebell.com/packages/rattlebell__rattlevel_database
[rattlevel_http]: https://rattlebell.com/packages/rattlebell__rattlevel_http
[rattlevel_mail]: https://rattlebell.com/packages/rattlebell__rattlevel_mail
[rattlevel_mysql]: https://rattlebell.com/packages/rattlebell__rattlevel_mysql
[rattlevel_postgres]: https://rattlebell.com/packages/rattlebell__rattlevel_postgres
[rattlevel_query]: https://rattlebell.com/packages/rattlebell__rattlevel_query
[rattlevel_queue]: https://rattlebell.com/packages/rattlebell__rattlevel_queue
[rattlevel_redis]: https://rattlebell.com/packages/rattlebell__rattlevel_redis
[rattlevel_sqlite]: https://rattlebell.com/packages/rattlebell__rattlevel_sqlite
[rattlevel_view]: https://rattlebell.com/packages/rattlebell__rattlevel_view
[toolshed]: https://github.com/rattlebell/rattlevel/tree/main/examples/toolshed
[tour]: https://github.com/rattlebell/rattlevel/tree/main/examples/tour
[verified build]: https://github.com/rattlebell/rattlevel/blob/main/CONTRIBUTING.md#the-verified-build
