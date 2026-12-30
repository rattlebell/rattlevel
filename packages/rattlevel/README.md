# @rattlebell/rattlevel

A web framework for the language Rattle, in one package: routes, forms, a database, logins, and work in the background.
It has no code of its own. It gives on what six core packages hold, sorted by task, so an application lists this one.

An independent framework inspired by Laravel, not affiliated with or endorsed by Laravel.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet. Under 0.x a minor
version may break the API.

This page builds one application from a new project to its test: a walking club that lists its walks, lets a user add
one, and tells the others by mail. You need to know the web and a little Rust.

1. [A new project](#a-new-project)
2. [What stands in it](#what-stands-in-it)
3. [The first route](#the-first-route)
4. [A page](#a-page)
5. [A form with validation](#a-form-with-validation)
6. [A table](#a-table)
7. [A login](#a-login)
8. [A job](#a-job)
9. [A test](#a-test)
10. [Make a part](#make-a-part)
11. [What comes from where](#what-comes-from-where)
12. [The prelude](#the-prelude)
13. [What to know](#what-to-know)

## A new project

```sh
npm install --global rattlebell
bell x @rattlebell/rattlevel new club
```

bell is the package manager of Rattle: it fetches packages and the compiler, and builds and runs the program. This guide
needs bell 0.12.0 or later, and `bell --version` shows yours. bell needs Node.js in a version that
[Install the CLI](https://rattlebell.com/docs/install-the-cli) names. What the compiler needs depends on the machine:

- **Linux on x86-64** runs it directly, with Python, or in Docker where Python is missing or too old.
- **macOS, and Linux on another processor,** run it in Docker, and your program too.

[Where the compiler runs](https://rattlebell.com/docs/building#where-the-compiler-runs) names the versions, and the
machines that cannot build.

`bell x` runs the program `rattlevel` of this package, and asks first whether you allow it. The command `new` of that
program writes a project into the folder `club`, which must not hold anything yet. It asks three questions, and the
first answer of each needs nothing beside bell:

| Option       | Answers                                                                                            |
| ------------ | -------------------------------------------------------------------------------------------------- |
| `--frontend` | `templates`, which the program fills in, or `react` or `vue`, whose pages Inertia connects to it   |
| `--styles`   | `plain`, a small stylesheet, or `tailwind`                                                         |
| `--database` | `sqlite`, which needs no server, `postgres`, or `mysql`                                            |

A script answers every question in the call, that of `bell x` too:

```sh
bell x --yes @rattlebell/rattlevel new club --frontend react --styles tailwind --database sqlite
```

The project has a first page, the table of its users, and a test. The command prints what starts it:

```sh
cd club
pnpm --dir frontend install
pnpm --dir frontend build
bell install
bell run -- migrate
bell run
```

The two lines of [pnpm](https://pnpm.io/installation), which you need beside Node.js then, are for React, Vue, and
Tailwind alone: Vite builds their folder `frontend/` before the program starts. Then the project answers at
`http://localhost:8000/`, and `bell run -- test` runs its test.

While you work on the frontend, `pnpm --dir frontend dev` follows your changes. With React and Vue it is the server of
Vite, which the program takes in place of the build once you lift the `#` before `APP_VITE` in `.env`.

With PostgreSQL or MySQL, the line `DATABASE_URL` in `.env` names a database that has to be there before `migrate`.
Where the program runs in Docker, `127.0.0.1` is the container itself, and a server on your machine is
`host.docker.internal` there. `.env` holds the lines for that behind a `#`: take them in place of the one above. MySQL
needs its public key there too, as "TLS" in [`rattlevel_mysql`][rattlevel_mysql] says.

`bell install` writes `rattlebell.lock` with the exact version of each package, which belongs into git. The folder holds
beside it:

```text
club/
  rattlebell.json    what the program is and needs
  .env               the settings of your machine, with the key of the application, never in git
  .env.example       the same settings without the key, for whoever clones the project
  .gitignore         what stays out of git
  frontend/          with React, Vue, or Tailwind: what Vite builds
  public/            with templates: the files that a browser gets as they are
  src/
    main.rt          the start: settings, services, commands
    site.rt          what the pages need: the templates, and the files of `public/` or the build of `frontend/`
    routes.rt        which function answers which address
    pages.rt         the functions that answer with a page
    database.rt      the database
    migrations.rt    the list of the migrations, each a file in `migrations/`
    checks.rt        the test
  views/             the templates, with React and Vue the one around every page
```

**Where `bell x` does not run the program:** it serves the machines that [Where a program runs][programs] names, and
takes a version once it is 72 hours old. On another machine, and before that, a project that depends on this package
runs it too. An empty one is enough:

```sh
mkdir -p start/src
cd start
touch src/lib.rt
bell init
```

Put the line `"minimumReleaseAgeExclude": ["rattlebell__*"],` above the line `rattle` of its `rattlebell.json`, which
lifts the 72 hours for the packages of `rattlebell`, and go on:

```sh
bell add @rattlebell/rattlevel
bell build
bell run rattlevel new club
```

`bell build` fetches the compiler, which `bell run rattlevel` does not. The last line writes `club` into `start`. Move
it out, and `start` can go.

## What stands in it

Each section from here on adds to the project, and after each one it builds, and `bell run -- test` passes. This guide
took the first answer to each question: templates, the small stylesheet, and SQLite. It says where another database asks
for more. In React or Vue the pages are components in the place of these templates, as
[`rattlevel_view`][rattlevel_view] explains.

Of the lines in `rattlebell.json`, these are worth a word:

- `root` is the file the program starts with. Without it bell looks for `src/lib.rt`.
- `private` keeps the program from being published.
- `rattle` pins the compiler.
- `minimumReleaseAgeExclude` lifts a hold for the packages of `rattlebell`: bell takes no version that is younger than
  72 hours, so that a bad one is noticed before it reaches you. Without this line a `bell add` fails for that long after
  a release, and names the time from which it works.
- `scripts` gives commands a name, by which `bell run <name>` runs them.

If bell says that a check at the platform still runs, the version is so new that rattlebell.com has not proven it yet:
[Using a version early][early] says what you can do.

`bell run` builds the program and starts it in the folder of `rattlebell.json`, so it finds what stands there: `.env`,
`views/`, and `public/`. What you write behind `--` goes to the program, as in `bell run -- migrate`, and
`bell run -- help` shows its commands. Ctrl+C ends it. In Docker, bell opens the port of the program at `127.0.0.1` of
your machine and writes a line with the address, so the addresses of this guide are the same there.

For a server, take the file `.rattlebell/build/club`, which `bell run` leaves, and the folders `views/` and `public/`,
or with React and Vue `views/` and `frontend/dist/`. It is a program for Linux on x86-64. Start it in the folder that
holds the two: it looks for them, and for `.env`, where it is started, not where its file lies. If you put it into an
image, that folder is the working directory, `WORKDIR` in a `Dockerfile`. The image has to hold the certificates of the
usual authorities too, which the program needs once it sends mails, and nothing outside of the container reaches the
program without `APP_ADDRESS=0.0.0.0:8000`.

## The first route

The start is `src/main.rt`. Its first line, **`#![dialect(Rust)]`**, says that the program is written as Rust, and with
it each file that `main.rt` names by `mod`. So each file you add needs its `mod` line there. Then come the settings:

```rust
sockets!(Listening, Stream);

config! {
    /// What the application is told from outside, by variables of the process or by the file `.env`.
    pub struct AppConfig {
        pub environment: Environment,
        pub address: ServerAddress,
        pub keys: AppKeys,
        pub database: DatabaseConfig,
        pub site: SiteConfig,
    }
}
```

- **`sockets!`** writes two types into your program: `Listening`, which waits for visitors, and `Stream`, a connection.
  You never use the types but to name them.
- **`config!`** declares the settings. `Env::load` in `main` reads the variables of the process and, below them, the
  file `.env`. `Environment` is the variable `APP_ENV`, and `production` where it is not set. `ServerAddress` is
  `APP_ADDRESS`, and `127.0.0.1:8000` without it.
- **Every fault of the settings comes at the start, all at once.** With `APP_ADDRESS=localhost` the program ends with
  `APP_ADDRESS: expected an IP address with its port, such as 127.0.0.1:8000`, and with a line for each other fault.

A route says which function answers which address. That function is a **handler**: it takes what it needs out of the
request as arguments, and what it returns is the response. Write one into `src/routes.rt`:

```rust
async fn greet(Path(name): Path<String>) -> String {
    format!("Hello, {}!", name)
}
```

And give it its address, by one more line in `define_routes` of that file:

```rust
routes.get("/hello/{name}", greet);
```

`http://localhost:8000/hello/Ada` answers `Hello, Ada!`, and the program writes one line for each request:

```text
2026-12-25T09:04:28.254769205Z INFO  http: request {http.request.method=GET http.route="/hello/{name}" http.response.status_code=200 duration_ms=0.952} trace_id=… span_id=…
```

- Nothing finds a route by itself. The address of a handler that `define_routes` does not name is a 404.
- Return a `Result` where something can fail, and use `?`. A panic, such as by `unwrap`, ends the whole program, with
  every other request in it.

What else a handler takes and gives is in [`rattlevel_http`][rattlevel_http], and all of `config!` in
[`rattlevel_app`][rattlevel_app].

## A page

A page is a template, a file in `views/`. Make the first one yours, `views/home.html`:

```html
{% extends "layout" %}
{% block body %}
<main>
  <h1>Walking club</h1>
  <p><a href="/walks">Our walks</a> and <a href="/about">who we are</a></p>
</main>
{% endblock %}
```

It fills the block `body` of `views/layout.html`, which holds what all pages share. With `APP_ENV=local` a request reads
the templates anew, so you see the change once you reload the page. The second page is `views/about.html`:

```html
{% extends "layout" %}
{% block body %}
<main>
  <h1>Who we are</h1>
  <p>We meet each Sunday at nine, whatever the weather, at one of these places:</p>
  <ul>{% for place in places %}<li>{{ place }}</li>{% endfor %}</ul>
</main>
{% endblock %}
```

`view_names!` in `src/pages.rt` lists the templates, each as a type. This one is a line behind that of `HomePage`:

```rust
AboutPage = "about";
```

The handler stands in the same file, and fills the template in:

```rust
pub async fn show_about(views: Views) -> View {
    let places = vec!["The old mill", "The lake"];
    views.view(AboutPage).with("places", &places).head(Head::new().title("Who we are"))
}
```

In `src/routes.rt` it gets its address, and its name in the `use` line of `show_home`:

```rust
use crate::pages::{show_about, show_home};
```

```rust
routes.get("/about", show_about);
```

- **A template escapes each value by its place.** So a name that somebody typed cannot put a script into your page.
- **`Head`** is what the layout writes as `{{ head }}`: the title, a description, and links.
- **A template that `view_names!` names and the folder lacks fails the start**, not the visit, with
  `the name "about" has no template`.
- A handler can return `Html` too, a text that goes out as it is and **escapes nothing**. There each value goes through
  `escape_html(&name)` first, both from `rattlebell__rattlevel::http`. One forgotten call is enough for a script.

`src/site.rt` reads the templates at the start and serves `public/`. The layouts and components of a template, and pages
in React or Vue by Inertia, are in [`rattlevel_view`][rattlevel_view].

## A form with validation

What a browser sends can be anything. `input!` declares which fields you take and the rules for each, and a handler gets
the values only where all of them hold. This is `src/form.rt`, which takes `WalkFormPage` from your `pages.rt`:

```rust
use rattlebell__rattlevel::prelude::*;
use rattlebell__rattlevel_view::{Head, View, Views};
```

```rust
input! {
    pub struct NewWalk by Anyone {
        pub title: String = [required => "Give the walk a name.", max_length(80)],
        pub kilometres: i32 = [min(1), max(60)],
    }
}
```

```rust
pub async fn show_walk_form(views: Views) -> View {
    views.view(WalkFormPage).head(Head::new().title("A new walk"))
}
```

```rust
pub async fn take_walk(log: Log, Valid(_walk): Valid<NewWalk>) -> Result<Redirect> {
    log.info("a walk came in");
    Ok(Redirect::to("/")?)
}
```

`WalkFormPage = "walk-form";` is its line in `view_names!`, and this is `views/walk-form.html`:

```html
{% extends "layout" %}
{% block body %}
<main>
  <h1>A new walk</h1>
  <form method="post" action="/walks">
    {% component "field" name="title", value=flash.old_input.title ?? "", error=errors.title ?? "" %}Name{% endcomponent %}
    {% component "field" name="kilometres", type="number", value=flash.old_input.kilometres ?? "", error=errors.kilometres ?? "" %}Kilometres{% endcomponent %}
    <p><button>Add the walk</button></p>
  </form>
</main>
{% endblock %}
```

Each field is a call of a **component**, a template that others put into their pages. It sees only the values that the
call names, and what stands between `component` and `endcomponent` goes to the place of its `slot`. This one is
`views/field.html`, and like `layout` it needs no line in `view_names!`, which names the pages alone:

```html
<p>
  <label>{% slot %}{% endslot %} <input name="{{ name }}" type="{{ type ?? "text" }}" value="{{ value ?? "" }}"></label>
  {{ error }}
</p>
```

`main.rt` gets `mod form;`. In `routes.rt` the two handlers get their lines,
`routes.get("/walks/new", show_walk_form);` and `routes.post("/walks", take_walk);`, and a `use` line of `crate::form`.

- **`by Anyone`** says who may send this input. Leave it out and the input does not compile, so nobody forgets the
  question.
- **A form that `input!` refuses leads back to its page.** There `errors` holds the first text for each field, and
  `flash.old_input` what the visitor had typed, both for this one time. The sessions of your project do that, which
  `build_application` in `main.rt` puts around `define_routes`. `?? ""` stands for a value that is not there. What a
  handler refuses by itself, as those of [the login](#the-forms-and-the-routes) do, brings its text and no old input.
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

What goes wrong the first time:

- **The form comes back empty, without a word of what was wrong.** Then the browser kept no cookie of the session. By
  `CookiePolicy::in_environment` in `main.rt` it takes one over plain HTTP with `APP_ENV=local` alone, which `.env`
  holds. Everywhere else it needs HTTPS.
- **A form gives a 403 from `curl` or a test.** `Csrf`, beside the sessions in `main.rt`, refuses a form that a page of
  another site sent. It reads the header `sec-fetch-site`, which every browser sends and they do not. Send
  `sec-fetch-site: same-origin` with it.

The rules, and how to write one, are in [`rattlevel_http`][rattlevel_http].

## A table

The walks have to outlive the program, so they go into the database.

### The change of the schema

A **migration** is one change of the tables, written as code. Each database remembers which ones it has had, so the same
command brings yours, that of a colleague, and that of the server to the same tables. The project has one already, for
the users. This is `src/migrations/create_walks.rt`:

```rust
use rattlebell__rattlevel::database::migrations::{Migration, Steps};
use rattlebell__rattlevel::query::schema::{create, drop, id, integer, string};

fn up(steps: &mut Steps) {
    steps.change(create("walks").add(id("id")).add(string("title", 80)).add(integer("kilometres")));
}

fn down(steps: &mut Steps) {
    steps.change(drop("walks"));
}

pub fn migration() -> Migration {
    Migration::new("0002_create_walks", up, down)
}
```

`src/migrations.rt` lists the migrations in the order in which they run. It gets `mod create_walks;`, and one more line
in its list:

```rust
create_walks::migration(),
```

A migration that ran anywhere is never changed: its name is remembered, so a change of its code does nothing there.
Write a new one, at the end of the list.

### The model

A **model** is a struct for the rows of a table. The derive writes a function for each column, such as `Walk::title()`,
so a column you misspell does not compile. This is `src/walks.rt`, which takes `form::NewWalk` and `pages::WalksPage`
from your own files:

```rust
use rattlebell__rattlevel::prelude::*;
use rattlebell__rattlevel_view::{Head, View, Views};
```

```rust
#[derive(Debug, Clone, Model, Serialize)]
#[database(table = "walks")]
pub struct Walk {
    #[database(key)]
    pub id: i64,
    pub title: String,
    pub kilometres: i32,
}

pub async fn list_walks(views: Views, Service(database): Service<Database>) -> Result<View> {
    let walks = Walk::query().order_by(Walk::title()).limit(100).all(&database).await?;
    Ok(views.view(WalksPage).with("walks", &walks).head(Head::new().title("Our walks")))
}
```

```rust
pub async fn add_walk(Service(database): Service<Database>, Valid(walk): Valid<NewWalk>) -> Result<Redirect> {
    Walk::create(&database, [Walk::title().set(walk.title), Walk::kilometres().set(walk.kilometres)]).await?;
    Ok(Redirect::to("/walks")?)
}
```

`WalksPage = "walks";` is its line in `view_names!`, and this is `views/walks.html`:

```html
{% extends "layout" %}
{% block body %}
<main>
  <h1>Our walks</h1>
  <ul>
    {% for walk in walks %}<li>{{ walk.title }}, {{ walk.kilometres }} km</li>{% else %}<li>None yet.</li>{% endfor %}
  </ul>
  <p><a href="/walks/new">Add a walk</a></p>
</main>
{% endblock %}
```

- `main.rt` gets `mod walks;`. In `routes.rt` the list gets the line `routes.get("/walks", list_walks);`, and `add_walk`
  takes the place of `take_walk`, which has done its work: take it out of `form.rt`.
- A template shows what it names and nothing else. Where a list goes out as JSON, give it a struct of its own, so a
  column you add later, such as a phone number, is not public by accident.
- Two lines for one address fail the start: `the routes "/walks" and "/walks" answer the same requests`.

### The connections as a service

A connection takes time to open, so the application keeps a few and lends them out. Such a thing, which is made once
and used by many handlers, is a **service**. You say how it is made, and whoever needs it asks for it by its type: a
function that makes a service as an argument, a handler by `Service<…>`. `src/database.rt` makes this one:

```rust
pub async fn open_databases(config: DatabaseConfig, handle: Handle, log: Log) -> Result<Databases> {
    Ok(Databases::open(&handle, &log, DatabaseSettings::new(config.connection(&handle)))?)
}
```

`DatabaseConfig` reads the variable `DATABASE_URL`. Each kind of database has a **driver**, a package of its own, whose
type this is. That of a server needs a connector too, which opens connections as `Listening` waits for them, and which
`connector!` or `mysql_connector!` declares in this file.

`build_application` in `main.rt` lists the services:

```rust
let services = Services::new()
    .value(config.keys.clone())
    .value(config.database.clone())
    .single(open_databases)
    .scoped(Database::for_request)
    .value(Records::in_memory());
```

- `value` hands over what is there already, `single` makes a service once, and `scoped` makes one for each request.
- `schema::commands(migrations::migrations, Vec::new)` below it gives the program the command `migrate` and those beside
  it. It takes the list of the migrations, and a second function that lists the **seeders**, which fill tables with rows
  to begin with. The club has none, and `Vec::new` gives the empty list.
- `on_stop` names what runs when the program stops. `Databases::close` waits for what still runs, and closes the
  connections.

Now make the table, and start the server:

```sh
bell run -- migrate
bell run
```

`migrate` shows each migration that ran. `migrate:status` shows where each one stands, and `migrate:rollback` takes back
the last ones.

Two more commands are there without a line in `main.rt`. `bell run -- route:list` shows every address of the program with
the middleware around it, also while the database is down. `bell run -- cache:clear` empties the cache, once the program
has one.

What goes wrong the first time:

| You see                                                                                  | Because                                                                              |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `DATABASE_URL: not set`                                                                  | there is no `.env` beside `rattlebell.json`, as in a new clone: copy `.env.example`  |
| `the application has faults:`, and below it a line with `nobody registered`              | a service is asked for, and no line of `.services` makes it                          |
| the server starts, and `/walks` is a 500 whose line in the log says `gave no connection` | the first query connects, not the start: the server of the database is down          |
| a 500 whose line in the log says `a name in it is wrong`, or `42P01` with PostgreSQL     | `migrate` did not run on this database: `migrate:status` shows what is still pending |

A file of SQLite gives no connection where its folder is not there. The visitor of a 500 sees `Internal Server Error`
alone. The cause stands in the log.

Queries, relations between models, and transactions are in [`rattlevel_database`][rattlevel_database].

## A login

HTTP forgets a visitor after each request. A **session** remembers them: the browser keeps a cookie with a random text,
and the server knows whose it is. Here everybody sees the walks, and whoever joined the club as a user adds one.

### The users

The project has the table `users` already, by its first migration. You write the model, and say by which column somebody
signs in. This begins `src/users.rt`, which takes `JoinPage` and `SignInPage` from your `pages.rt`:

```rust
use rattlebell__rattlevel::app::{Secret, Services};
use rattlebell__rattlevel::auth::{sign_in_name, users, Auth, Credentials, Passwords, SignedIn};
use rattlebell__rattlevel::cache::RateLimiter;
use rattlebell__rattlevel::database::rules::{refuse_taken, unique};
use rattlebell__rattlevel::prelude::*;
use rattlebell__rattlevel_view::{Head, View, Views};
```

```rust
#[derive(Clone, Model)]
#[database(table = "users")]
pub struct User {
    #[database(key)]
    pub id: i64,
    pub name: String,
    pub email: String,
    pub password_hash: Option<String>,
    pub stamp: String,
}

users! { pub struct Users of User by email; }

pub fn services() -> Services {
    Services::new().single(Passwords::start).single(RateLimiter::in_memory).single(Users::open)
}
```

- **`users!`** writes the service `Users`, which finds a user by the key or, for the sign in, by the `email`. The
  struct needs the fields `password_hash` and `stamp` under these names, or the program does not compile.
- The name that somebody types at the sign in is looked up by its `sign_in_name`: in small letters, and without the
  blanks around it. So the column behind `by` holds that form too, which `join_club` below writes. A name that is
  stored as it was typed may never be found again.
- The table holds a **hash** of the password, from which nobody gets the password back.
- The **stamp** is a random text beside it. Each session remembers the stamp it began with, so a new one signs the
  user out everywhere. A new password brings a new stamp.
- Of two changes of a password at once, one is written and the other is not, so neither undoes half of the other.
- A user whose row is gone is signed out with the next request.
- The `RateLimiter` slows down whoever tries passwords. It counts in the program.

### The key and the sessions

`new` drew the **key of the application** and wrote it into `.env`, as `APP_KEY`. It protects what the application hands
to a browser. Whoever has it can forge that, so it stands in `.env` and never in git, and each machine has its own. This
command makes another one, for a server or a new clone:

```sh
bell run -- make-key
```

It cannot need the key, so `main` asks for such commands before it reads the settings:

```rust
fn main() -> Result<ExitCode, Box<dyn Error>> {
    if let Some(code) = lone_commands().run_alone() {
        return Ok(code);
    }
    let config = AppConfig::from_env(&Env::load()?)?;
    Ok(build_application(&config)?.main::<Listening>(config.address.socket()))
}
```

- Without a key every command but these ends with `APP_KEY: not set`. Keep the one you have: another key signs everybody
  out, unless the old one goes into `APP_PREVIOUS_KEYS`.
- `Records::in_memory()` among the services keeps the sessions in the program, so a restart signs everybody out. Several
  programs side by side need one place for them: [`rattlevel_redis`][rattlevel_redis] has it.
- `every` in `build_application` runs a function again and again beside the server. The one there forgets the sessions
  that are over.

### The forms and the routes

The rest of `src/users.rt` are the two forms and their handlers:

```rust
input! {
    pub struct Joining by Anyone {
        name: String = [required, max_length(100)],
        email: String = [required, email, max_length(254)] then [unique(User::email())],
        password: Secret<String> = [required, min_length(12)],
    }
}

input! {
    pub struct SigningIn by Anyone {
        email: String = [required],
        password: Secret<String> = [required],
    }
}

pub async fn show_joining(views: Views) -> View {
    views.view(JoinPage).head(Head::new().title("Join the club"))
}

pub async fn show_signing_in(views: Views) -> View {
    views.view(SignInPage).head(Head::new().title("Sign in"))
}

pub async fn join_club(
    auth: Auth<Users>,
    Service(database): Service<Database>,
    Service(passwords): Service<Passwords>,
    Valid(form): Valid<Joining>,
) -> Result<Redirect> {
    let credentials = Credentials::begin(Some(passwords.hash(form.password.expose()).await?))?;
    let row = [
        User::name().set(form.name),
        User::email().set(sign_in_name(&form.email)),
        User::password_hash().set(credentials.stored_hash()),
        User::stamp().set(credentials.stamp().as_str()),
    ];
    let created = User::create(&database, row).await;
    let user = created.map_err(|error| refuse_taken(error, "users_email_unique", "email"))?;
    auth.sign_in(&user).await?;
    auth.intended_or("/walks/new")
}

pub async fn sign_in(auth: Auth<Users>, Valid(form): Valid<SigningIn>) -> Result<Redirect> {
    let attempt = auth.attempt(&form.email, form.password.expose()).await;
    attempt.map_err(|failure| failure.beside("email"))?;
    auth.intended_or("/walks/new")
}

pub async fn sign_out(auth: Auth<Users>) -> Result<Redirect> {
    auth.sign_out().await?;
    Ok(Redirect::to("/")?)
}

pub async fn show_me(SignedIn(user): SignedIn<User>) -> String {
    format!("You are signed in as {}.", user.name)
}
```

- The rules behind `then` run once the others hold. `unique` asks the table whether somebody has the address already.
- `refuse_taken` stands beside `unique` because the rule may miss an address that is taken: two who join with it at
  once both pass, and so may somebody who types it with capitals, since the rule compares the text as it was typed. The
  index of the table, whose name is `users_email_unique`, then refuses the second one, who gets the answer of the
  rule and no 500.
- `Secret` keeps the password out of the log and out of `flash.old_input`, and `expose` hands it over.
- `beside` shows a failed sign in beside the field `email`. It does not say whether the name or the password was wrong,
  since that would tell who has an account.
- After `beside` and `refuse_taken` the fields come back empty, unless the handler gives what was typed along, by
  `InputErrors::of_field(…).with_old_input(…)`, as [`rattlevel_auth`][rattlevel_auth] shows.
- `intended_or` leads back to the page that asked for the sign in, and else to its argument.
- `SignedIn<User>` as an argument is the user. A guest gets a 401 there.

`JoinPage = "join";` and `SignInPage = "sign-in";` are the lines in `view_names!`. This is `views/join.html`:

```html
{% extends "layout" %}
{% block body %}
<main>
  <h1>Join the club</h1>
  <form method="post">
    {% component "field" name="name", value=flash.old_input.name ?? "", error=errors.name ?? "" %}Name{% endcomponent %}
    {% component "field" name="email", type="email", value=flash.old_input.email ?? "", error=errors.email ?? "" %}Email{% endcomponent %}
    {% component "field" name="password", type="password", error=errors.password ?? "" %}Password{% endcomponent %}
    <p><button>Join</button></p>
  </form>
</main>
{% endblock %}
```

And this is `views/sign-in.html`:

```html
{% extends "layout" %}
{% block body %}
<main>
  <h1>Sign in</h1>
  <form method="post">
    {% component "field" name="email", type="email", value=flash.old_input.email ?? "", error=errors.email ?? "" %}Email{% endcomponent %}
    {% component "field" name="password", type="password", error=errors.password ?? "" %}Password{% endcomponent %}
    <p><button>Sign in</button></p>
  </form>
  <p><a href="/join">Join the club</a></p>
</main>
{% endblock %}
```

In `routes.rt`, `Guard` becomes the first line of `define_routes`, and the pages of the account get their lines. Those
of `/walks/new` and of `add_walk` move into the group:

```rust
routes.middleware(<Guard<Users>>::by_session());
```

```rust
routes.get("/join", show_joining);
routes.post("/join", join_club);
routes.get("/sign-in", show_signing_in);
routes.post("/sign-in", sign_in);
routes.post("/sign-out", sign_out);
routes.get("/me", show_me);
routes.group(|routes| {
    routes.middleware(Authorize::signed_in_or_to("/sign-in"));
    routes.get("/walks/new", show_walk_form);
    routes.post("/walks", add_walk);
});
```

They come from here:

```rust
use rattlebell__rattlevel::auth::{Authorize, Guard};
```

```rust
use crate::users::{join_club, show_joining, show_me, show_signing_in, sign_in, sign_out, Users};
```

- A **middleware** runs before the handlers of its routes. `Sessions` finds the session, `Csrf` refuses a form that a
  page of another site sent, and `Guard` finds the user. They run in this order, since each needs the one before: the
  first two stand in `main.rt`, around all that `define_routes` holds.
- The **group** has a middleware of its own, which leads a guest to `/sign-in`.

`main.rt` gets `mod users;`, and one more line in the chain of `build_application`:

```rust
.services(users::services())
```

**You sign in and are a guest again?** Then the browser kept no cookie, as [above](#a-form-with-validation) for a form
that comes back empty.

New passwords by mail, tokens for programs, and rights are in [`rattlevel_auth`][rattlevel_auth].

## A job

A mail takes a second, and a club has many users. Nobody should wait for that behind a form. A **job** is work for
later: the handler writes down what is to be done, and a **worker** does it.

```sh
bell add @rattlebell/rattlevel_mail
```

This is `src/news.rt`. From your own files it takes `form::NewWalk`, `users::User`, `walks::Walk`, and the `Stream` of
`main.rt`, by `use crate::Stream;`:

```rust
use rattlebell__rattlevel::app::{connector, Handle, Services};
use rattlebell__rattlevel::database::Databases;
use rattlebell__rattlevel::prelude::*;
use rattlebell__rattlevel::queue::{DatabaseQueue, Dispatch, Job, Jobs, Queue, QueueSettings, Worker, WorkerSettings};
use rattlebell__rattlevel_mail::rattlebell__http_client_async::{Client, Settings};
use rattlebell__rattlevel_mail::{Address, MailConfig, MailTemplates, Mailable, Mailer, Message};
```

```rust
#[derive(Serialize, Deserialize)]
pub struct TellUser {
    pub walk: i64,
    pub user: i64,
}

impl Job for TellUser {
    const NAME: &'static str = "tell-user";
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

async fn tell_user(job: TellUser, databases: Databases, mailer: Mailer) -> Result<()> {
    let database = databases.database();
    let Some(walk) = Walk::find(&database, job.walk).await? else { return Ok(()) };
    let Some(user) = User::find(&database, job.user).await? else { return Ok(()) };
    let id = format!("walk-{}-{}", job.walk, job.user);
    mailer.send(&WalkMail { id, to: Address::parse(&user.email)?, title: walk.title }).await?;
    Ok(())
}
```

That is the job and what it does. The rest of the file makes the mailer, says who runs the job, and adds a walk together
with its jobs:

```rust
connector!(Connecting, Stream);

async fn open_mailer(config: MailConfig, handle: Handle, log: Log) -> Result<Mailer> {
    let client = Client::new(&handle, Connecting, Settings::default())?;
    let templates = MailTemplates::new(config.brand(), &[])?;
    Ok(config.mailers(&client, &log, templates).build(&log)?)
}

pub fn jobs() -> Jobs {
    Jobs::new().on(tell_user)
}

async fn open_queue(databases: Databases) -> Result<Queue> {
    Ok(Queue::open(QueueSettings::new(DatabaseQueue::new(databases)))?)
}

pub fn services(mail: &MailConfig) -> Services {
    let mails = Services::new().value(mail.clone()).single(open_mailer);
    mails.value(jobs()).value(WorkerSettings::new()).single(open_queue).single(Worker::open)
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
            let users = User::query().column(&database, User::id()).await?;
            let jobs = users.into_iter().map(|user| Dispatch::of(TellUser { walk, user })).collect();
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
- **One job for each mail.** One job for all of them would begin from the first user again when the tenth mail fails.
- **`transaction`** makes the walk and its jobs one step: both stand in the database, or neither does.

`routes.rt` takes `add_walk` from `news.rt` from now on, and the one of `walks.rt` can go, with its `use` line. In
`main.rt` the settings of the mails are one more line of `AppConfig`, whose type comes from
`rattlebell__rattlevel_mail`. Beside `mod news;` and the line `use rattlebell__rattlevel::queue;` it gets two more in
the chain of `build_application`:

```rust
pub mail: MailConfig,
```

```rust
.services(news::services(&config.mail))
```

```rust
.commands(queue::commands(&news::jobs()))
```

The jobs wait in tables of the database, which bring their own migrations. `src/migrations.rt` takes `queue` too, and
puts them behind yours:

```rust
pub fn migrations() -> Vec<Migration> {
    let mut migrations = vec![
        create_users::migration(),
        create_walks::migration(),
    ];
    migrations.extend(queue::migrations());
    migrations
}
```

The mails need a sender. It is one more line in `.env`, and in `.env.example` for the others:

```text
MAIL_FROM=Walking club <club@example.com>
```

The test names its own settings and reads no `.env`, so a setting without a default needs a line there too. In
`src/checks.rt` it goes in front of the one with `let config`:

```rust
settings.push(("MAIL_FROM", "club@example.com"));
```

Run `migrate` again, and start the server. The worker is a command of the same program, in a second terminal beside it:

```sh
bell run -- queue:work
```

With `APP_ENV=local`, which `.env` holds, a mail goes into the log and to nobody.

- **No mail comes, and nothing fails?** Then no worker runs. The jobs wait until one does.
- To have one program do both, add `.on_start(queue::work_beside_server)` to the chain of `build_application`.
- `MAIL_MAILER: not set` ends a program that is not told `APP_ENV=local`, since on a server a mail has to go somewhere:
  name the provider there. [`rattlevel_mail`][rattlevel_mail] says how, and has templates for mails.

What fails is tried again, and what fails for good is kept: `queue:failed` shows it. Chains of jobs, a schedule, and
workflows are in [`rattlevel_queue`][rattlevel_queue].

## A test

A test asks the application as a browser would, without a server, a database, or a provider of mail. bell runs no
`#[test]` functions, so the test is a command of the program, which ends at the first assertion that does not hold. It
is `src/checks.rt`, and asks for the first page so far:

```rust
async fn check_home(client: &Client) -> Result<()> {
    let home = client.get("/").await?;
    assert_eq!(home.status(), Status::OK);
    // A page of Inertia has an attribute in the tag, by which its client changes the title.
    assert!(home.text()?.contains(">club</title>"));
    Ok(())
}
```

The list and the mail need a database, for which something else answers. These lines take the place of the three that
name `log`, `prelude`, and `testing`, and `news::{TellUser, WalkMail}` comes from your own files:

```rust
use rattlebell__rattlevel::database::driver::Answer;
use rattlebell__rattlevel::database::{ConnectionSettings, DatabaseSettings, Databases};
use rattlebell__rattlevel::log::Logger;
use rattlebell__rattlevel::prelude::*;
use rattlebell__rattlevel::query::{Dialect, Value};
use rattlebell__rattlevel::queue::{MemoryQueue, Queue, QueueSettings};
use rattlebell__rattlevel::testing::{Client, FakeDriver};
use rattlebell__rattlevel_mail::{Address, Mailer, Mailers, Outbox};
```

```rust
/// A database that the driver answers for.
fn open_fake(handle: &Handle, driver: &FakeDriver) -> Result<Databases> {
    let settings = DatabaseSettings::new(ConnectionSettings::new(driver.clone()));
    Ok(Databases::open(handle, &Logger::to(std::io::sink()).log(), settings)?)
}

/// A mailer whose mails go into the outbox.
fn build_mailer(outbox: &Outbox) -> Result<Mailer> {
    let mailers = Mailers::new("test").with("test", outbox.clone()).from(Address::parse("club@example.com")?);
    Ok(mailers.build(&Logger::to(std::io::sink()).log())?)
}

fn answer_walk() -> Result<Answer> {
    let row = vec![Value::BigInt(7), Value::Text("Round the lake".to_string()), Value::Int(12)];
    Ok(Answer::of_rows(&["id", "title", "kilometres"], vec![row])?)
}
```

```rust
async fn check_list(handle: &Handle, config: &AppConfig) -> Result<()> {
    let driver = FakeDriver::new(Dialect::Sqlite);
    driver.reply(Ok(answer_walk()?));
    let application = build_application(config)?.replace(open_fake(handle, &driver)?);
    let started = application.log(Logger::to(std::io::sink())).start(handle).await?;
    let client = Client::new(started.dispatcher().clone());

    let walks = client.get("/walks").await?;
    assert_eq!(walks.status(), Status::OK);
    assert!(walks.text()?.contains("Round the lake"));
    Ok(started.stop().await?)
}
```

```rust
async fn check_mail(handle: &Handle, config: &AppConfig) -> Result<()> {
    let queue = Queue::open(QueueSettings::new(MemoryQueue::new()))?;
    queue.dispatch(TellUser { walk: 7, user: 1 }).await?;
    let outbox = Outbox::new();

    let driver = FakeDriver::new(Dialect::Sqlite);
    driver.reply(Ok(answer_walk()?));
    let texts = ["Ada", "ada@example.com", "a hash", "a stamp"].map(|text| Value::Text(text.to_string()));
    let user = [vec![Value::BigInt(1)], texts.to_vec()].concat();
    driver.reply(Ok(Answer::of_rows(&["id", "name", "email", "password_hash", "stamp"], vec![user])?));

    let application = build_application(config)?.replace(open_fake(handle, &driver)?);
    let worker = application.replace(queue).replace(build_mailer(&outbox)?);
    let ran = worker.command(handle, &["queue:work", "--until-empty"], &[]).await;
    assert_eq!((ran.code(), ran.output()), (0, "1 done, 0 to come again, 0 failed\n"));
    assert_eq!(outbox.sent().of::<WalkMail>().to("ada@example.com").with_text("Round the lake").count(), 1);
    Ok(())
}
```

`check` calls both behind `started.stop().await?;`, by `check_list(&handle, &config).await?;` and
`check_mail(&handle, &config).await?;`. Then run the test:

```sh
bell run -- test
```

- **`Client`** hands a request to the application and gets the response. No port is opened.
- **`FakeDriver`** is a database that answers what you told it, in this order. A query it has no answer for is an error,
  so tell it one for each. It writes the SQL of the `Dialect` you name, `Dialect::Postgres` for PostgreSQL, and does not
  read it: whether a database takes a query shows on that database alone.
- **`replace`** puts a service of the test in the place of the real one. All others stay, so the test runs what the
  server runs.
- **`MemoryQueue`** and **`Outbox`** hold the jobs and the mails, for the test to look at.
- `run_alone` in `main` runs `test` before it reads the settings, so the test needs no `.env`.
- **A job that "is to come again"** failed in the test. A reply that lacks a column of the model is the usual cause.

A row of a fake answer has the columns of the model, all of them. A test that signs in asks through a `Browser`, which
`Browser::new(&client)` gives: it keeps the cookies, and sends the header that `Csrf` reads. [`examples/tour`][tour]
does so for every page and form of this club, over a database of SQLite in memory.

## Make a part

The parts of this guide have forms that come back in each application. The command `make` writes the file of one, which
compiles as it stands:

```sh
bell run make handler Walk
```

```text
Wrote src/walk_handlers.rt

Nothing is found by itself, so add these lines:

In src/main.rt, beside the other `mod` lines:
    mod walk_handlers;

In the function that defines the routes, such as that of src/routes.rt, below its middleware:
    routes.group(crate::walk_handlers::define_routes);

Read on: https://rattlebell.com/packages/rattlebell__rattlevel#user-content-the-first-route
```

**It changes no file that stands.** Your lists stand where you put them, and who may reach a route is for you to say. So
`make` prints each line with its place, and you put it there. Until then the new file does nothing.

| Kind         | Such as              | Writes                                                                                 |
| ------------ | -------------------- | -------------------------------------------------------------------------------------- |
| `model`      | `Walk`               | `src/walks.rt`, a struct for the rows of a table; `--migration` adds the table         |
| `migration`  | `add_level_to_walks` | `src/migrations/add_level_to_walks.rt`, a change of the schema with its way back       |
| `seeder`     | `Walk`               | `src/seeders/walk.rt`, rows to begin with                                              |
| `handler`    | `Walk`               | `src/walk_handlers.rt`, a page with its route                                          |
| `form`       | `NewWalk`            | `src/new_walk.rt`, an input with its rules, its page, and its routes                   |
| `middleware` | `RequireToken`       | `src/require_token.rt`, what runs around the handlers of its routes                    |
| `policy`     | `Walk --user User`   | `src/walk_policy.rt`, who may do what with a model: nobody, until you say so           |
| `job`        | `RemindUser`         | `src/remind_user.rt`, work for later, and what does it                                 |
| `event`      | `WalkAdded`          | `src/walk_added.rt`, what happened, with a function that hears of it                   |
| `mail`       | `ReminderMail`       | `src/reminder_mail.rt`, a mail, for which you add `@rattlebell/rattlevel_mail`         |
| `command`    | `SendReminders`      | `src/send_reminders.rt`, a command of the program with its options                     |
| `test`       | `Walk`               | `src/walk_checks.rt`, a test that asks the application by the `client` of `checks.rt` |

- `bell run make` alone lists the kinds.
- A name is `NewWalk` or `new_walk`, whichever you like: the type and the file follow from it.
- **A migration sorts behind those that stand.** Its name begins with the time, as in
  `2026_12_25_090428_create_walks`, or with a later one where a migration below `src/` has that already.
  `create_<table>` and `add_<column>_to_<table>` get their steps written. With any other name you write them.
- **The first seeder brings its list along.** Migrations and seeders are listed in `src/migrations.rt` and
  `src/seeders.rt`. Where the application has no such file yet, `make` writes it too, with the new part in it.
- **A file that stands stays as it is.** `make` ends with an error that names it, and writes nothing.
- `--json` prints the files and the lines as JSON, for a tool.

`bell run make` is a script of `rattlebell.json`, which `rattlevel new` writes. In a project without it, add the line, or
call `bell run rattlevel make`, which does the same:

```json
"scripts": { "make": "bell run rattlevel make" }
```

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

A new project has the driver of its database and `rattlevel_view`. You add each other one in the same steps, as the club
did with the mails:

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

[`examples/tour`][tour] is this club as a program: the new project with what this guide adds, and a test of every page.
`examples/toolshed` is a whole application, with a frontend in React, mails, uploads, and changes that reach open pages.

## License

Apache License 2.0, see [LICENSE](LICENSE).

[early]: https://github.com/rattlebell/rattlevel#using-a-version-early
[programs]: https://rattlebell.com/docs/published-programs#where-a-program-runs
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
