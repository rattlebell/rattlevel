# @rattlebell/rattlevel_mail

The mail of the web framework rattlevel: what an application says in a mail, how it looks, and how it gets to a
provider. A mail is a type of the application, its HTML comes from templates with a layout for the clients of mail, and
Resend or Amazon SES takes it.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet. Under 0.x a minor
version may break the API.

## Example

```rust
use beasync::Handle;
use rattlebell__http_client_async::{Client, Settings};
use rattlebell__rattlevel_app::{config, sockets, Application, Env, FromEnv, Log, Service, Services};
use rattlebell__rattlevel_http::{Json, Result, Router, Routes, Status};
use rattlebell__rattlevel_mail::{Address, MailConfig, MailTemplates, Mailable, Mailer, Message, Record};
use rattlebell__serialize::Deserialize;

sockets!(Listening, Stream);
rattlebell__http_client_async::beasync_connector!(Connecting, Stream);

config! {
    pub struct AppConfig {
        pub address: String = "APP_ADDRESS" or "127.0.0.1:8000".to_string(),
        pub mail: MailConfig,
    }
}

const TEMPLATES: &[(&str, &str)] = &[(
    "welcome",
    r#"{% extends "mail.layout" %}
{% block content %}
<h1>Welcome, {{ name }}</h1>
{% component "mail.button" url=url %}Look around{% endcomponent %}
{% endblock %}"#,
)];

struct Welcome {
    guest: Address,
}

impl Mailable for Welcome {
    fn message(&self, templates: &MailTemplates) -> Result<Message> {
        let values = Record::new()
            .with("name", self.guest.name().unwrap_or("friend"))
            .with("url", "https://shop.example.com/start");
        Ok(Message::new("Welcome to the shop").to(self.guest.clone()).html(templates.render("welcome", values)?))
    }
}

#[derive(Deserialize)]
struct SignUp {
    email: Address,
}

async fn sign_up(Service(mailer): Service<Mailer>, Json(form): Json<SignUp>) -> Result<Status> {
    mailer.send(&Welcome { guest: form.email }).await?;
    Ok(Status::ACCEPTED)
}

fn define_routes(routes: &mut Routes) {
    routes.post("/sign-up", sign_up);
}

async fn build_mailer(config: MailConfig, handle: Handle, log: Log) -> Result<Mailer> {
    let client = Client::new(&handle, Connecting, Settings::default())?;
    let templates = MailTemplates::new(config.brand(), TEMPLATES)?;
    Ok(config.mailers(&client, &log, templates).build(&log)?)
}

fn build_application(config: &AppConfig) -> Application {
    let services = Services::new().value(config.mail.clone()).single(build_mailer);
    Application::new(Router::new().routes(define_routes)).services(services)
}

fn main() -> std::result::Result<(), Box<dyn std::error::Error>> {
    let config = AppConfig::from_env(&Env::load()?)?;
    build_application(&config).run::<Listening>(config.address.parse()?)?;
    Ok(())
}
```

With this `.env` a developer finds each mail in the log, and nothing is sent:

```text
APP_ENV=local
MAIL_FROM="Shop <shop@example.com>"
```

## Messages

A `Mailable` is a type that holds what the mail tells. It gives a `Message`, with the recipients in it, and nothing else
names one at the send. `Mailer::compose` checks the message and makes an `Email` of it, which never changes again.

| Part                                 | What it takes                                                                             |
| ------------------------------------ | ----------------------------------------------------------------------------------------- |
| `Message::new(subject)`              | up to 998 bytes, without a control character                                              |
| `from`                               | the sender, in place of the one that all mails of the application have                    |
| `to`, `cc`, `bcc`                    | one more recipient, up to 50 in all                                                       |
| `reply_to`                           | one more address for the answers                                                          |
| `html`, `text`                       | the bodies, at least one of them not blank                                                |
| `attach`                             | one more file                                                                             |
| `header`                             | a header the package does not write itself, such as `List-Unsubscribe`, up to 900 bytes   |
| `tag`                                | a name and a value that the provider counts the mail under, so nothing personal           |
| `with`                               | what one transport alone reads, such as a `ResendTemplate`                                |
| `id`                                 | the id of the mail in place of a random one, for a mail that can be composed twice        |

- **A message that no transport can send is an `Err` before anything is sent**: one without a recipient or a body, with
  a line break in a header, or over a limit. Every fault comes at once, and none shows what the mail says.
- **An `Address` is parsed and never taken as a text**, so what a form brought holds no second recipient and no header.
  It is a field of a `Json<T>` or a `Form<T>` like any other. It is ASCII: a domain beyond it goes in as its `xn--`
  form.
- An `Attachment` comes from bytes by `new`, from the disk by `read`, or from an `Upload` of `rattlevel_http` by
  `from_upload`. Its content type follows from the ending of its name, unless `with_type` says another. `inline` shows
  it as an image within the HTML. The bodies and the attachments of a mail have at most 25 MiB together.
- `message` runs where the mail is sent and cannot wait. So a file is read before, and is a field of the type.

## Templates

`MailTemplates` renders HTML by [`rattlebell__template`][template], which escapes each value by its place. An
application gives its templates by name, and all of them are parsed at the start. The built-in ones write their styles
into the elements, since many clients of mail read no style sheet:

| Name          | What it is                                   | What it takes                                                        |
| ------------- | -------------------------------------------- | -------------------------------------------------------------------- |
| `mail.layout` | the whole document, which a mail extends     | the blocks `title`, `preheader`, `content`, and `footer`, and `lang` |
| `mail.header` | the logo or the name of the brand            | nothing: the layout includes it                                      |
| `mail.footer` | the name of the brand                        | nothing: the layout includes it                                      |
| `mail.button` | a link that looks like a button              | `url`, a `kind`, and its text as the content                         |
| `mail.panel`  | its content on a ground of its own           | the content                                                          |
| `mail.table`  | a table of data                              | `rows`, and if you like `headings` and `align`                       |

```text
{% extends "mail.layout" %}
{% block preheader %}It arrives on {{ day }}{% endblock %}
{% block content %}
{% component "mail.table" headings=headings, rows=rows, align=align %}{% endcomponent %}
{% component "mail.button" url=url, kind="secondary" %}Track it{% endcomponent %}
{% component "mail.panel" %}<p>Questions? Answer this mail.</p>{% endcomponent %}
{% endblock %}
```

- A mail that fills no `title` has the name of the brand there, and `lang` is `en` where it is missing. The `kind` of a
  button is `primary`, `secondary`, or `danger`. A row is a list of cells, and `align` has `left`, `center`, or `right`
  for each column.
- **A template of the application under one of these names takes its place**, for the other built-in ones too. A layout
  of your own has to offer each block that your mails fill, or `MailTemplates::new` gives a `TemplateFault`.
- Every template sees `brand.name`, `brand.url`, and `brand.logo_url`. The last two are null where the brand has none. A
  component sees its arguments alone, with commas between.
- **A mail without a text of its own gets one out of its HTML.** Mark a table that only lays out the page with
  `role="presentation"`, or its cells are read as those of a data table. A link needs a whole address: a relative one is
  left out of the text. `text("")` sends the HTML alone.
- `html` takes the `Html<String>` of `rattlevel_http`, so a page that something else rendered is a body too.

## Mailers

`MailConfig` is a section of `config!` that reads the mailers from the environment, with every fault at once:

| Variable                                                                  | What it says                                                  |
| ------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `APP_ENV`                                                                 | the `Environment` of `rattlevel_app`                          |
| `MAIL_FROM`                                                               | the sender of each message that names none. It is needed      |
| `MAIL_MAILER`                                                             | the default mailer. Not set, it is `log`                      |
| `MAIL_FAILOVER`                                                           | the mailers of `failover` in their order, with commas between |
| `RESEND_API_KEY`                                                          | defines the mailer `resend`                                   |
| `AWS_REGION`, else `AWS_DEFAULT_REGION`                                   | defines the mailer `ses`                                      |
| `SES_CONFIGURATION_SET`                                                   | goes along with each mail of `ses`                            |
| `AWS_ACCESS_KEY_ID` with `AWS_SECRET_ACCESS_KEY`, and `AWS_SESSION_TOKEN` | fixed credentials of `ses`                                    |
| `APP_NAME`, `APP_URL`, `MAIL_LOGO_URL`                                    | the `Brand` of the templates                                  |

Without fixed credentials `ses` takes those of the role of its container, for which AWS sets variables of its own, and
else those of the role of its machine. A second section, read from an `Env::prefixed`, has its variables behind the
prefix, but for `APP_ENV` and those that AWS sets for a container. The doc of `MailConfig` says all of it.

An application adds a transport of its own between `mailers` and `build`, and `MAIL_MAILER` or `MAIL_FAILOVER` can name
it. `Mailers` does the same without the environment:

```rust
let mailer = config.mail.mailers(&client, &log, templates).with("smtp", Smtp::new(settings)).build(&log)?;
```

- **The mailer `log` writes whole mails into the log**, with their addresses and texts, so there is none in production.
  An `APP_ENV` that is not set is production, so there `MAIL_MAILER` is needed. A name that nothing defines ends the
  start too.
- `failover` asks its mailers in their order until one takes the mail, and each it passes over is a warning. It goes on
  after a provider that gave no answer too: a mail that comes twice does less harm than one that does not come.
- `via` gives another mailer for the setup, which becomes a service of its own, such as `struct NewsMailer(Mailer)`. So
  no handler names a mailer by a text.
- The client is that of `rattlebell__http_client_async`, which the application makes once and shares. One that asks for
  the role of a machine or a container goes through no proxy and has no `Reach::Public`, since that address is within.
- The credentials of a role are kept and renewed before they end. Of a machine only version 2 of the metadata service is
  asked.

## Errors and another try

`send` waits for the answer of the provider. Its error becomes a 500 by `?`, with a detail for the log that names the
mailer, the type of the mail, and the `SendError`. That one also stands in the extensions of the error, and says by
`retry` whether another try makes sense: `Later`, `After` a pause the provider named, or `Never`. This `Retry` of
`rattlevel_app` stands there too, for what reads the errors of every package alike.

```rust
let email = mailer.compose(&Welcome { guest })?;
if let Err(error) = mailer.deliver(&email).await {
    match error.retry() { … }
}
```

- **Another try is another `deliver` of the same `Email`.** A second `send` is another mail with another id, unless the
  message names its own by `id`.
- `resend` takes the id of the mail as its idempotency key, so for 24 hours a second try sends no second mail. SES has
  no such key: after an `Unanswered` the mail may come twice.
- **`send_in_background` answers a request before the provider did.** It checks the mail first, so what does not hold is
  still the error of the request. Then it hands the send to the `Background` of `rattlevel_app`, which logs its error
  and which the stop of the application waits for. Nothing tries that mail again, and a crash loses it: one that has to
  arrive belongs into a queue.

  ```rust
  mailer.send_in_background(&background, &Welcome { guest }).await?;
  ```

- `Receipt::id` is the id the provider gave the mail. Both providers write a `Message-ID` of their own.
- **No key, no address, and no body stands in an error or a `Debug`.** The message of a provider is left out, since it
  can name an address: its status and its code stand there.

## A queue

An `Email` is a value that serializes with its attachments, and reading it back checks it again. So a job carries it:
the request composes, the job delivers, and `SendError::retry` says whether the job runs again. A job that composes
itself names the `id` of the message, such as `order-shipped-4711`, so that it stays one mail when the job runs twice.

`deliver` gives the bare `SendError`, of which a `?` keeps the text alone. So a job that gives the error on puts the
`Retry` into its extensions, as `send` does, where the worker of the queue finds it:

```rust
let failed = |error: SendError| Error::internal(&error.to_string()).with_extension(error.retry());
mailer.deliver(&email).await.map_err(failed)?;
```

## A transport of your own

A transport implements one function, which gets the whole mail. One over SMTP takes the envelope from `from` and
`recipients`, and the message from `to_bytes`:

```rust
impl Transport for Smtp {
    fn send<'a>(&'a self, email: &'a Email) -> BoxedIn<'a, Result<Receipt, SendError>> {
        Box::pin(async move {
            let recipients = email.recipients();
            let answer = self.deliver(email.from().email(), &recipients, email.to_bytes()?).await?;
            Ok(Receipt::new(Some(answer.queue_id)))
        })
    }
}
```

- `to_bytes` writes RFC 5322 with MIME, and no `Bcc`: whom a hidden copy goes to stands in the envelope alone. The dots
  at the start of a line are for the transport to double.
- What it alone reads is a `TransportOption`, which a message takes by `with` and the transport reads by
  `Email::option`. It serializes with the mail, so its `NAME` stays the same.
- It has a deadline of its own, logs nothing, and tells by its `SendError` whether another try makes sense.

## A test without a provider

An `Outbox` is a transport that keeps what was sent. Each question narrows the mails to those that fit:

```rust
let outbox = Outbox::new();
let mailer = Mailers::new("test").with("test", outbox.clone()).from(sender).build(&log)?;
…
let sent = outbox.sent().of::<Welcome>().to("ada@example.com").with_subject("Welcome to the shop");
assert_eq!(sent.with_text("Look around").count(), 1);
```

`refuse` lets every later send fail with an error of your choice.

## What an application has to know

- **A panic ends the process**, with every request in it. A `Mailable` runs within the request that sends it, and so does
  a `Transport` of your own: neither calls `unwrap` on what a request brought or takes an index without a check.
- **A provider that took a mail has not delivered it.** What comes later, such as a bounce, it tells by its own ways.
- A header in ASCII goes out as it is, so a text such as `=?utf-8?…?=` in one is read as an encoded word.
- `Resend` needs a recipient in `to`. A mail with a body the provider makes, such as a `ResendTemplate`, is one that no
  other transport can send, so a failover to another provider does not help it.
- `Attachment::read` takes a path the application chose. One that a request brought leads to any file of the machine.
- What an upload holds nobody compared with its name.
- The `Debug` of an `Address`, an `Attachment`, a `Message`, and an `Email` shows nothing personal, so a test compares
  values and prints none. `AwsCredentials`, `ContainerEndpoint`, and `MailConfig` hold secrets, so they have no
  comparison, and the first two have no `Debug` either. The types that hold a client, a log, a transport, or parsed
  templates, such as `Mailer`, `Outbox`, and `MailTemplates`, are no values, so they have neither.

## Not here

- No SMTP: a transport over it is a package of its own, over the trait above.
- No attachment from an address on the network, since a URL that came with a request would reach what lies within.
- No address beyond ASCII and no conversion to `xn--`, since no published package holds it.
- No DKIM signature: both providers sign.
- No mail at a later time, and no queue: the queue of the framework carries an `Email` once it is there.

## License

Apache License 2.0, see [LICENSE](LICENSE).

[template]: https://rattlebell.com/packages/rattlebell__template
