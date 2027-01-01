# @rattlebell/rattlevel_view

The pages of the web framework rattlevel: templates rendered on the server, pages whose component runs in the browser
through [Inertia][inertia], and the assets that Vite builds for both. It stands on [`rattlevel_http`][rattlevel_http]
and [`rattlevel_app`][rattlevel_app], and its templates are those of [`template`][template], which escapes each value by
its place.

An independent implementation of the Inertia protocol, not affiliated with or endorsed by Inertia or Laravel.

The functions of `Prop` state a contract, and all but `Prop::of` and `Prop::lazy` are total. The other public functions
state none so far and are partial, so a `#[total]` caller cannot call them yet. "What is proven" says what holds inside.
Under 0.x a minor version may break the API.

## Example

```rust
use rattlebell__rattlevel_app::{Application, Services};
use rattlebell__rattlevel_http::{Response, Result, Router, Routes};
use rattlebell__rattlevel_view::{
    serve_build, view_names, HandleInertia, Head, Inertia, InertiaApp, Prop, View, Views, Vite,
};

view_names! {
    pub views AppViews {
        HomePage = "home";
        AppRoot = "app";
    }
}

async fn show_home(views: Views) -> View {
    views.view(HomePage).with("teas", &vec!["Assam", "Darjeeling"]).head(Head::new().title("Tea"))
}

async fn show_teas(inertia: Inertia) -> Result<Response> {
    let reviews = Prop::lazy(async { Ok(vec!["Strong.", "Too strong."]) });
    inertia.page("Teas/Index").with("teas", &vec!["Assam"]).prop("reviews", reviews.deferred()).render().await
}

fn define_routes(routes: &mut Routes) {
    routes.get("/", show_home);
    routes.get("/teas", show_teas);
}

fn build_application() -> Result<Application> {
    let vite = Vite::built("frontend/dist", "/build", &["src/site.css", "src/main.ts"])?;
    let router = Router::new().routes(define_routes).routes(|routes| serve_build(routes, &vite));
    let head = Head::new().title("Shop").title_template("{title} · Shop");
    let views = Views::builder().folder("views").names::<AppViews>().head(head).vite(vite).read()?;
    let inertia = InertiaApp::builder(&views, AppRoot).build()?;
    let router = router.global(HandleInertia::new(inertia.clone()));
    Ok(Application::new(router).services(Services::new().value(views).value(inertia)))
}
```

[`examples/notes`][notes] is a whole small application with a page of each kind, a frontend in React, and its test.

## Views

`Views` are the templates of an application, read and checked once at the start. The name of one is its path below the
folder without `.html`, such as `products/list`, and `view_names!` makes each name a type, so a misspelled one does not
compile. A declared one without a template is a fault of the start, as an empty one is and one that stands twice, each
a `NameFault` like those of the routes. All faults come at once, but for those within the templates, of which
`template` tells the first, and only once every file and folder can be read.

A template has layouts, components, and slots, which the README of [`template`][template] explains:

```html
{% extends "layout" %}
{% block main %}
  {% for tea in teas %}{% component "parts/card" title=tea %}<p>From the garden.</p>{% endcomponent %}{% endfor %}
{% endblock %}
```

A value is anything with a `Serialize`, and three layers of them lie over each other, the upper one hiding the name in
those below: that of the page (`View::with`), that of the middleware (`SharedData::value`), and that of the application
(`ViewsBuilder::share`).

**Everything is escaped by its place.** Only a `TrustedHtml`, given by `View::with_html`, is written as it is, and
`TrustedHtml::from_trusted` is where the application vouches for it.

The package gives some values itself, so no other can have their names:

| Name      | In a template                                                                                       |
| --------- | --------------------------------------------------------------------------------------------------- |
| `head`    | the elements of the head of the page                                                                |
| `vite`    | the elements of each entry of the frontend, `{{ vite["src/main.ts"] }}`                             |
| `nonce`   | the nonce of `ContentSecurityPolicy`, for a script of the template, or null                         |
| `errors`  | the first text of each field that was wrong, `{{ errors.email ?? "" }}`                             |
| `flash`   | what the last request left, `{{ flash.status ?? "" }}`                                              |
| `inertia` | in the root view of Inertia, the page                                                               |

- A handler takes `Views` as an argument, which knows its request. A job that writes a mail takes the same service as
  `Service<Views>` and calls `View::render`: it gets the values of the application and nothing of a request.
- `reloading(true)` reads the folder anew at each request, for the machine of a developer. A template that does not read
  is then a 500 of the request.
- A value that a template names and nobody gives is a 500 when the page is rendered, with the template, the line, and
  the name in the log. `a ?? b` takes `b` in its place.

## The head of a page

A `Head` holds the title, the `meta` elements, the properties of Open Graph, the canonical address, and links. A
template page and a page of Inertia take the same one:

```rust
let head = Head::new()
    .title(&tea.name)
    .description(&tea.summary)
    .canonical(&urls.absolute(&path)?)
    .open_graph("og:image", &tea.image_url)
    .link(Link::new("alternate", &feed).media_type("application/atom+xml"));
```

Three layers lie over each other here too, those of `ViewsBuilder::head`, `SharedData::head`, and the page. For each
name the upper one counts. A link is the same one by its relation, its address, its language, and its media together, and
of `canonical` there is one alone.

A `title_template` goes around the titles above it, and `whole_title` around it. One without a `{title}` is a fault of
the start in the head of the application, and a 500 in that of a middleware or a page. A page with any `og:` property
gets `og:title` and `og:description` out of its title and description where it names none.

## The assets of Vite

`Vite::built` reads the manifest that `vite build` writes once `build.manifest` is `true`, and `Vite::dev_server` names
the files of the running server of Vite in place of it. `Vite::of` takes the server where it has an address, and else
the build:

```rust
let vite = Vite::of(config.vite.as_deref(), "frontend/dist", "/build", &["src/site.css", "src/main.ts"])?;
let router = Router::new().routes(|routes| serve_build(routes, &vite));
```

- An entry is written with its styles, a `modulepreload` for each script it imports, and the script, each with its
  `integrity`. What a script imports stands before it, as Vite orders the styles, so its own styles win.
- A frontend that is not built, an entry that the manifest lacks, and a file of the build that does not read are faults
  of the start, all told at once. So is an address of the files with a `?` or a `#`, behind which none could stand. With
  the server of Vite its address alone is looked at, so a developer needs no build.
- **`serve_build` adds the route of the files**, below the path that the build got. It adds none for the server of Vite,
  nor for the URL of a network that delivers them. Where the folder is a link, the pages and the route stay with the
  build it led to at the start.
- A browser keeps a file below `assets/` for good, since Vite writes a hash of the content into its name. A frontend
  that names its files otherwise, or has an `assets/` in its folder `public`, takes the `Files` of `rattlevel_http` in a
  handler of its own. The manifest and every other hidden file are a 404.

`ContentSecurityPolicy` sends a policy with a new nonce for each request, and each element of `Vite` names it:

```rust
let policy = "script-src 'nonce-{nonce}' 'strict-dynamic'; object-src 'none'; base-uri 'none'";
let router = Router::new().global(ContentSecurityPolicy::new(policy)?);
```

`reporting_only` makes it one that refuses nothing, to try a policy before it counts. A handler that writes a script of
its own takes the `Nonce` as an argument.

### The configuration of Vite

`vite.config.ts` names the path below which `serve_build` serves the build, asks for the manifest, and lists the same
entries as `Vite::of`. A template loads each by its name, the stylesheet as well as the script. `server.origin` is the
address of the server of Vite, so that an image or a font which a stylesheet names comes from there too:

```ts
export default defineConfig({
  base: '/build/',
  build: { manifest: true, rollupOptions: { input: ['src/site.css', 'src/main.ts'] } },
  plugins: [vue()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true, origin: 'http://127.0.0.1:5173' },
});
```

The address that `Vite::of` takes for this server is `http://127.0.0.1:5173/build`, with the `base` behind the port.

- **Vue** needs its plugin, `@vitejs/plugin-vue`, and nothing else. `vue-tsc` 3.4, which checks its types, does not
  start with TypeScript 7, so such a frontend stays at TypeScript 6.
- **React** needs `import '@vitejs/plugin-react/preamble'` as the first line of the entry beside its plugin, since no
  template writes the script that Vite puts into a page of its own.
- **Tailwind** needs its plugin, `@tailwindcss/vite`, and its import in the stylesheet that a page loads. It finds the
  classes in the folder of the frontend by itself. The templates stand outside it, so the stylesheet names their folder
  too, by the path from its own. This is `src/site.css`:

  ```css
  @import "tailwindcss";
  @source "../../views";
  ```

  While the server of Vite runs, the classes of a file that is new since its start do not come. The
  [starters][starters] bring them by a small plugin beside that of Tailwind, in
  `inertia_tailwind/frontend/vite.tailwind.ts`.
- The server of Vite gives its files to a page from any port of `localhost` and `127.0.0.1`. Where a developer opens the
  application under another host, `server.cors` names its origin.

## Inertia

A page of Inertia is a component of the frontend with its props. The first visit of a browser gets the root view with
the page as data, and each later one, which the client of Inertia makes, gets the page as JSON. It is version 3 of the
[protocol][protocol], and the handler is the same for both. The root view is a template of the application:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    {{ head }}
    {{ vite["src/site.css"] }}
    {{ vite["src/main.ts"] }}
  </head>
  <body>{{ inertia }}</body>
</html>
```

The entry of the frontend starts the client of Inertia, `@inertiajs/react` or `@inertiajs/vue3`, as the documentation of
Inertia shows it for each. `serverHead: true` among the options of `createInertiaApp` has the client take the head of
each later page too. The [starters of `rattlevel`][starters] are the same small application with each of the two, with
every file of its frontend.

`HandleInertia` is a global middleware. It answers a client with older assets with a 409, on which it loads the whole
page anew, and it turns each redirect into the form that the client can follow: a 303 after a `PUT`, `PATCH`, or
`DELETE`, and a visit of the browser for another site or a target with a fragment. So a handler gives the `Redirect` of
`rattlevel_http` as it always does. Where it is missing around a route with an `Inertia`, the application does not
start.

A visit can lead to a page that is none of Inertia too, such as a login out of a template: a `GET` of the client that
gets HTML becomes a 409, on which the browser loads that page itself, so its handler runs twice. So does a prefetch and
a partial reload, such as one that ends at the login since the session is over. An error stays as it is.

### Props

`Prop::of` holds a value that is there, and `Prop::lazy` a future that loads one. **Only the props that a visit gets are
loaded, all at the same time.** What else a prop is, it says by a function, and they go together:

| Function                                     | The prop                                                            |
| -------------------------------------------- | ------------------------------------------------------------------- |
|                                              | comes on each full visit, and on a partial reload that asks for it  |
| `always()`                                   | comes on every visit                                                |
| `optional()`                                 | comes only when a partial reload asks for it                        |
| `deferred()`, `deferred_in(group)`           | is asked for once the page stands, in one request for each group    |
| `rescued()`                                  | is left out of a partial reload where it fails to load              |
| `merged()`, `prepended()`, `deeply_merged()` | is joined with what the client has                                  |
| `merged_at(path)`, `prepended_at(path)`      | the same for a list inside the prop, such as `data`                 |
| `matched_on(path)`                           | names the member by which a merge knows an item again, such as `id` |
| `once()`, `once_for(time)`, `once_as(key)`   | is kept by the client over its visits, and not loaded while it is   |
| `refreshed()`                                | is sent once more although the client keeps one                     |

A prop that every page needs comes from `InertiaAppBuilder::share`, or from a middleware by `SharedData::prop`. One of a
middleware that holds a value reaches the page of an error too, after a page that failed; one that a future loads
reaches the first page alone. The component gets `errors` as a prop on every page, and the flash data beside the props.
A prop that fails to load answers the request in place of the page. A partial reload alone goes without one that is
`rescued`, and leaves a warning in the log, with the error as `Log::with_error` writes it.

### Errors, history, and rendering on the server

`InertiaPage::render_into` writes a page into a response that is there, with its status and its error for the log. So a
middleware behind `HandleInertia` shows every error as a page of the frontend:

```rust
async fn show_errors(mut request: Request, next: Next) -> Result<Response> {
    let inertia = Inertia::extract(&mut request).await?;
    let response = next.run(request).await;
    if response.error().is_none() {
        return Ok(response);
    }
    let status = response.status().code();
    inertia.page("Error").with("status", &status).render_into(response).await
}
```

- `encrypting_history` has the browser encrypt what it keeps of a page for the way back, and `clearing_history` drop the
  key: a login page that follows a logout says so. Both need `https`.
- `InertiaAppBuilder::server_rendering` has the component of a first visit rendered by the process that Inertia ships,
  such as `node dist/ssr/ssr.js`, at a URL of `http`. A process that is away, fails, or is later than the deadline
  leaves a warning in the log and a page that the browser renders. The program declares what connects to it by the
  macros of `rattlevel_app`:

```rust
sockets!(Listening, Stream);
connector!(Connecting, Stream);

let inertia = InertiaApp::builder(&views, AppRoot)
    .server_rendering(Connecting, "http://127.0.0.1:13714", Duration::from_millis(500))
    .build()?;
```

## A test of a page

`PageObject` reads the page out of a reply of the `Client` of `rattlevel_http`, whether that is a document or JSON, and
makes the requests that the client of Inertia makes from there:

```rust
let page = PageObject::read(&client.get("/teas").await?)?;
assert_eq!(page.component(), "Teas/Index");
assert_eq!(page.prop_as::<String>("teas.0")?, "Assam");
assert!(page.prop("reviews").is_none(), "the reviews are deferred");

let page = PageObject::read(&client.send(page.reload(&["reviews"]).build()?).await)?;
assert_eq!(page.prop_as::<String>("reviews.0")?, "Strong.");
```

The error of a nested field stands under the path of the field, so `page.prop("errors.address.city")` finds it. A test
needs no built frontend: `Vite::dev_server` reads nothing.

## What the sessions of `rattlevel_auth` do for a page

This package keeps nothing over a request itself. It shows the `FieldErrors` and the `Flash` in the extensions of the
request, where [rattlevel_auth] puts them, or any middleware in its place:

```rust
async fn add_tea(Service(teas): Service<Teas>, session: Session, Valid(tea): Valid<NewTea>) -> Result<Redirect> {
    teas.add(tea).await?;
    session.flash("status", &"Saved.")?;
    Ok(Redirect::to("/teas")?)
}
```

- A form that is refused, by `Valid` or by the handler, leads back to its page. That one has the errors, and what the
  visitor had filled in as `old_input` of the flash data. The client of Inertia keeps the fields by itself.
- `Sessions` can stand around `HandleInertia` or behind it. What waits for a page is still there once a 409 had the
  client or the browser load it anew: the extensions of the response name the target to a middleware around, and those
  of the request tell one behind for which answers that happens.

## What an application has to know

- **A panic ends the process**, with every request in it. `rattlevel_http` says what that means for a handler, and it
  holds for the future of a prop too.
- **Every prop reaches the browser**, whether the component shows it or not. Give it what the page shows, and no struct
  of the database.
- The version of the assets is a hash of the manifest, so each build that changed a file has the browsers load the page
  anew at their next visit. With the server of Vite it is empty. One that the application gives by
  `InertiaAppBuilder::version` is of visible characters of ASCII with blanks between them alone, since the browser sends
  it back in a header.
- `Inertia` and `Nonce` ask at the start for the middleware around their route. One that stands around everything by
  `Dispatcher::wrapped_in` the router does not see, so both have to be middleware of the router.
- What this package reads is bounded: a folder of views by 16 levels, 10,000 templates, and a mebibyte each, a file of a
  build by 64 MiB, a page that the server rendered by 16 MiB, and the names that a header of Inertia lists by 256, past
  which the request is a 400.
- `PageObject` has no order, since the `Value` of the package `json` has none, and its comparison counts the order of
  the members, which is another one in a document than in JSON. The types that hold templates, closures, or futures,
  such as `Views`, `View`, `Prop`, `SharedData`, `Inertia`, and `InertiaApp`, are no values, so they have neither a
  comparison nor a `Debug`.

## What is proven

`bell check`, the verified build of bell, proves this, and no proof takes an axiom:

- **What a function of `Prop` says.** A new prop is what the first line of the table of props says, and each function
  below it changes that one thing alone, and never the value or the future that loads it. `once_for`, `once_as`, and
  `refreshed` each keep what the others said.
- **Which props a visit gets.** Each prop goes one way: it is sent, it stays with the client that keeps it, it is
  announced as deferred, or it is left out, as the table of props says. An `optional` prop is sent only on a partial
  reload that asks for it, a deferred one never on a full visit, and a `once` prop not on a full visit while the client
  keeps it, unless it is `refreshed`. An `always` prop is sent on every visit, but one that is `once` too is left out of
  a full visit as any other `once` prop is. Only what loads those that are sent goes on to be loaded. The errors stand
  before the props of the application, as an `always` prop. The head stands behind them, and an empty one is left out of
  a full visit.
- **What the client is told of them:** the paths of each merge but for those it resets, the groups of the deferred props
  in their order, and for how long it keeps a prop.
- **What a partial reload leaves of a prop.** Of an object each member stays that is asked for, unchanged and in its
  order, and so at each depth. A member that a path of `X-Inertia-Partial-Except` leads to is gone, whatever
  `X-Inertia-Partial-Data` says, and where that header is missing, a member that no path leads to is whole. A value
  without members is whole, and nothing nests deeper than before.
- **What the page object holds.** `component`, `props`, `url`, and `version` are always there, and every other field
  exactly where it says something, so never null, false, or empty. The props are those that were sent and loaded, and
  nothing else. The first one that fails is the error of the page, and a partial reload alone passes over one that is
  `rescued`.
- **What a header of the client says.** Its value is read as UTF-8 where it is that, and else each byte is a character
  of Latin-1. A list of names is cut at its commas, each name without the space around it and an empty one left out. A
  header with more than 256 names, and only such a one, gives no list, for which the request is a 400. A partial reload
  counts for a page of the component that it names alone.
- **How the client follows a redirect.** It leaves for a target that is not of the own site, and makes the visit to one
  with a fragment itself, but for a prefetch. Of the others a 302 becomes a 303 exactly after a method that is none of
  `GET`, `HEAD`, and `POST`. A location that starts with no `/`, no `\`, and no scheme of section 3.1 of RFC 3986 is
  merged with the page as section 5.2.3 merges paths, and a `..` in it is left to the browser. So `12:30` is a path,
  since no scheme starts with a digit. Before a target is judged, each blank and each byte beyond ASCII in it is
  escaped, and a `\` behind its path, and nothing else of it changes.
- **Which page the client loads anew.** The check of its assets has it do so exactly for a `GET` whose version is
  another one. The address of that page starts with one `/` and no second one.

Each function with a contract always ends and never panics, but for seven of which that is not proven: `Prop::of` and
`Prop::lazy`, the one that takes the address of a page out of its request, the one that sorts the props, the one that
adds the errors and the head to them, and the two that write the page. Each of the last four may drop a future or an
error of the application, and no contract says what such a drop does. The functions around these that take the headers
out of a request and write an answer have no contract, and nothing is proven of them.

**The part on a partial reload speaks of a value that is a JSON text of at most 128 levels.** Each value of a prop is
one, since it was read from such a text, but no contract says so.

**What stands between `rattlevel_http` and the functions above is tested and not proven**, since what they call there
states no contract: the headers and the path of a request, a response, and `Redirect::to`, whose check alone is proven
in that package. So no proof says which header is read for what, which answer a decision becomes, or that a target of
the own site is one. It is tested too that a page whose path `Redirect::to` refuses, such as one with a `\`, is loaded
anew by the address `/`, and any other one by its own with one `/` in place of those at its start. The same holds for
the few lines that load the props between the plan and the page. The merge of paths is stated in words of this package,
and no law compares it with the package `url`.

## Not here

- No props that a broadcast refreshes: they come with `rattlevel_broadcast`.
- No infinite scroll of Inertia, no check of a form before it is sent, no mark for integers larger than JavaScript
  holds, and no redirect that keeps the fragment.
- No address of a single asset, and no structured data in the head: a template writes that as a
  `<script type="application/ld+json">`.
- No start and no watch of the process that renders on the server: what supervises the application runs it beside.

## License

Apache License 2.0, see [LICENSE](LICENSE).

[inertia]: https://inertiajs.com
[protocol]: https://inertiajs.com/the-protocol
[template]: https://rattlebell.com/packages/rattlebell__template
[rattlevel_http]: https://rattlebell.com/packages/rattlebell__rattlevel_http
[rattlevel_app]: https://rattlebell.com/packages/rattlebell__rattlevel_app
[rattlevel_auth]: https://rattlebell.com/packages/rattlebell__rattlevel_auth
[notes]: https://github.com/rattlebell/rattlevel/tree/main/examples/notes
[starters]: https://github.com/rattlebell/rattlevel/tree/main/packages/rattlevel/bins/rattlevel/starters
