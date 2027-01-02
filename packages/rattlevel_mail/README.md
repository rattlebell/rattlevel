# @rattlebell/rattlevel_mail

The mail of the web framework rattlevel: what an application says in a mail, how it looks, and how it gets to a
provider. A mail is a type of the application, its HTML comes from templates with a layout for the clients of mail, and
Resend or Amazon SES takes it.

A public function is `#[total]` only where "What is proven" says so. Every other one is partial, and a `#[total]` caller
cannot call it yet. Under 0.x a minor version may break the API.

## Example

```rust
use rattlebell__http_client_async::{Client, Settings};
use rattlebell__rattlevel_app::{
    config, connector, sockets, Application, Env, FromEnv, Handle, Log, ServerAddress, Service, Services,
};
use rattlebell__rattlevel_http::{Json, Result, Router, Routes, Status};
use rattlebell__rattlevel_mail::{Address, MailConfig, MailTemplates, Mailable, Mailer, Message, Record};
use rattlebell__serialize::Deserialize;

sockets!(Listening, Stream);
connector!(Connecting, Stream);

config! {
    pub struct AppConfig {
        pub address: ServerAddress,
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
    build_application(&config).run::<Listening>(config.address.socket())?;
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

## Ways to send

Each of the three composes and checks the mail at the call, so what does not hold is the error of the request:

```rust
mailer.send(&Welcome { guest }).await?;
mailer.send_in_background(&background, &Welcome { guest }).await?;
queue.dispatch(mailer.job(&Welcome { guest })?).await?;
```

|                                     | `send`                  | `send_in_background` | `job`, through a queue                  |
| ----------------------------------- | ----------------------- | -------------------- | --------------------------------------- |
| The request waits for               | the provider            | nothing              | the store of the queue                  |
| Where the provider is down          | an error of the request | a line in the log    | another attempt                         |
| Where the process dies              | the mail may be lost    | the mail may be lost | another attempt                         |
| Where a transaction is rolled back  | the mail is out         | the mail is out      | no mail, by `queue.with(&database)`     |
| Until it is sent, the mail stands   | in memory               | in memory            | **in the store, for all who read that** |

- **A mail that has to arrive goes through a queue**, and so does one that belongs to a transaction. Only a
  `DatabaseQueue` on the connection of that database writes the mail together with the change. Any other store gets it
  after the commit, and it is lost where the process ends in between or the store fails then.
- **A mail with a secret does not**, such as one with a link that resets a password: "What stands in the store" says why
  and what to do in its place.
- `send_in_background` hands the send to the `Background` of `rattlevel_app`, which logs its error and which the stop of
  the application waits for. Nothing tries that mail again.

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
  message names its own by `id`. Whether a provider that has the mail already sends it once more says the table under
  "A queue", whose worker makes these tries by itself.
- `deliver` gives the bare `SendError`, of which a `?` keeps the text alone. `error.retry().into_error(detail, error)`
  makes the error that `send` gives, with both in its extensions.
- `Receipt::id` is the id the provider gave the mail. Both providers write a `Message-ID` of their own.
- **No key, no address, and no body stands in an error or a `Debug`.** The message of a provider is left out, since it
  can name an address: its status and its code stand there.

## A queue

A mail goes through the queue of [`rattlevel_queue`](../rattlevel_queue/README.md) as the job `SendMail`. The package
brings its handler, which the application adds to its jobs once. It takes the service `Mailer`, and the start tells
where there is none:

```rust
Jobs::new().on(send_invoice).join(rattlevel_mail::jobs())
```

`Mailer::job` composes the mail and gives its job, which a queue takes as any other, with all that a `Dispatch` says:

```rust
queue.dispatch(mailer.job(&Welcome { guest })?).await?;

let reminder = Dispatch::of(mailer.job(&Reminder { guest })?).on_queue(Emails).after(Duration::from_secs(3600));
queue.with(&database).dispatch(reminder.unique(format!("reminder-{}", guest.id))).await?;
```

- **All mails share their unique keys**, since a key counts for the name of a job and each mail is a
  `rattlevel-mail.send`. So a key names the kind of the mail too, as `reminder-` does here.
- **The mail is that of the call**, with its text and its date. One that goes out in a week may tell what no longer
  holds. For such a one the application writes a job that holds an id, and composes and sends in its handler. It names
  the `id` of the message, such as `reminder-4711`, so that each attempt is the same mail.
- **An error decides about the next attempt.** A mail that the provider refuses for good, such as one to an address that
  it does not take, is a failed job at once. Where the provider is down, the mail comes again after ten seconds,
  doubling up to an hour, or after the pause that the provider named where that is longer. It fails after 12 attempts,
  which last some three and a half hours, and more with such pauses. An attempt may take ten minutes.
- **A provider takes only so many mails in a second**, and one that it turns away has lost an attempt. So mails that go
  out by the thousand are a job of the application, as below, on a queue of their own and behind the `RateLimited` of
  `rattlevel_queue`, which holds a mail back without taking an attempt.
- **A mail of the default mailer goes by the default one of the worker**, so a change of `MAIL_MAILER` holds for the
  mails that wait too. A mail of `mailer.via("ses")?.job(..)` goes by `ses`: keep that one defined until its mails are
  gone, since a mail whose mailer nothing defines is a failed job.
- Nobody gets the `Receipt` of a queued mail.

**A job of the application holds a `SendMail`** where the handler of the package does not fit: for other attempts,
another deadline, a middleware, or the mailer of a second `Mailers`, which the service `Mailer` does not know:

```rust
#[derive(Serialize, Deserialize)]
struct SendNews {
    mail: SendMail,
}

impl Job for SendNews {
    const NAME: &'static str = "send-news";

    fn options() -> JobOptions {
        JobOptions::new().queue(News).attempts(3).deadline(Duration::from_secs(300))
    }
}

async fn send_news(job: SendNews, news: NewsMailer) -> Result<()> {
    job.mail.send(&news.0).await?;
    Ok(())
}

queue.dispatch(SendNews { mail: news.0.job(&Issue { number })? }).await?;
```

### The same mail twice

A job runs at least once: where a worker dies behind the answer of the provider, or the answer is lost, the mail is sent
again. Each attempt sends it under the same id, which `resend` gives the provider as its idempotency key:

| Transport       | A second attempt at a mail that the provider has already                                  |
| --------------- | ----------------------------------------------------------------------------------------- |
| `resend`        | sends nothing, for 24 hours after the first one                                           |
| `ses`           | sends the mail again, since SES has no such key                                           |
| `failover`      | sends it again where another mailer takes it, which knows nothing of the key of the first |
| one of your own | sends nothing where it gives `Email::id` to a provider that has such a key                |

An attempt can come later than these 24 hours: after a pause of up to a day that a provider named, behind a worker that
was down, or by `queue:retry`. So can a mail come twice whose first attempt went by a mailer that is no longer the
default one.

### What stands in the store

**A queued mail stands in the store as readable JSON**, with its recipients, its text, and its attachments, and whoever
reads the store or a backup of it reads the mail. Nothing encrypts it.

- **A mail with a secret does not go through the queue**, such as one with a link that resets a password. Send it by
  `send`, or dispatch a job of the application that holds the id of the guest, and draw the secret and compose the mail
  in its handler. That one names no `id` then, since each attempt is another mail.
- **It is gone once the mail is sent. A failed job keeps the whole mail** until somebody forgets it: `queue:failed`
  shows its id and its error, `queue:retry` sends it again, and `queue:forget --before 2026-12-23` deletes the old
  ones. None goes by itself, so run that command now and then.
- **A mail that follows other jobs, in a chain or a batch, stands there from their dispatch on.** A failed job keeps the
  mails behind it too, until it is forgotten. An ended batch keeps those that never started, such as the one for a
  failure that did not come, until `queue:prune-batches --before 2026-12-23` deletes it.
- No error, no line of the log, and no `Debug` shows any of it but the type of the `Mailable`. What somebody else wrote
  into the store is checked as a mail that is composed, and one that does not hold is a failed job.
- **A mail is as large as the queue lets a job be**, which is a mebibyte unless `QueueSettings::max_payload` says
  another limit. Base64 makes a third more of each file, so some 750 KB of attachments fit, far less than the 25 MiB
  that a mail may have, and all that follows one job or one batch shares one limit. A larger one is an `Err` of the
  dispatch, at the call. Raise the limit as far as the store reads, which `rattlevel_postgres` does up to 16 MiB, or
  have a job of the application hold the name of the file and read it in its handler.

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
  `Email::option`. It serializes with the mail, so its `NAME` stays the same. That one has up to 64 letters, digits,
  `.`, `_`, and `-`.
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

A queued mail stands in the `MemoryQueue` of the test, which `SentEmails::queued` asks the same questions. A worker
sends it to the outbox by `run_until_empty`, and over an `AtOnceQueue` each dispatch does so by itself:

```rust
let queued = SentEmails::queued(store.dispatched::<SendMail>());
assert_eq!(queued.of::<Welcome>().to("ada@example.com").count(), 1);

assert_eq!(worker.run_until_empty().await?.done(), 1);
assert_eq!(outbox.sent().of::<Welcome>().count(), 1);
```

## What an application has to know

- **A panic ends the process**, with every request in it. A `Mailable` runs within the request that sends it, and so does
  a `Transport` of your own: neither calls `unwrap` on what a request brought or takes an index without a check.
- **A provider that took a mail has not delivered it.** What comes later, such as a bounce, it tells by its own ways.
- **The text out of an HTML hides what `hidden`, an `aria-hidden` of `true`, or a `display` in a `style` hides, and
  nothing else.** A client still shows what an `aria-hidden` marks, since it is there for the eye alone. No style sheet
  is read, and no other property, such as a `font-size` of 0. A `display` that CSS does not know counts too, where a
  client passes over it, and a `/*` in an address or in quotes starts a comment like any other. The labels of an `svg`,
  the letters of a `math`, and the content of an `xmp` are left out.
- **That text follows the tags and builds no tree, so broken HTML can give another one than a client shows.** What a
  second `body` says of the first is not read, and a link whose end tag stands in a hidden block goes on behind that
  block. More is left out than in a client behind a `template`, a `plaintext`, an `svg`, or a `math` without an end tag,
  where nothing more is read, in a `table` or a `form` behind a hidden `p` without one, and behind a hidden `b` whose
  end tag stands in another block. A hidden element without an end tag in another hidden one, or in an `svg`, ends with
  that, where a client can leave it open and hide what follows.
- A header in ASCII goes out as it is, so a text such as `=?utf-8?…?=` in one is read as an encoded word.
- `Resend` needs a recipient in `to`. A mail with a body the provider makes, such as a `ResendTemplate`, is one that no
  other transport can send, so a failover to another provider does not help it.
- `Attachment::read` takes a path the application chose. One that a request brought leads to any file of the machine.
- What an upload holds nobody compared with its name.
- The `Debug` of an `Address`, an `Attachment`, a `Message`, an `Email`, and a `SendMail` shows nothing personal, so a
  test compares values and prints none. `AwsCredentials`, `ContainerEndpoint`, and `MailConfig` hold secrets, so they have no
  comparison, and the first two have no `Debug` either. The types that hold a client, a log, a transport, or parsed
  templates, such as `Mailer`, `Outbox`, and `MailTemplates`, are no values, so they have neither.

## What is proven

`bell check`, the verified build of bell, proves this of an `Address`, of an `Email` and its bytes, of the text made out
of an HTML, of the `Mailers` of an application, and of what `Ses` and `Resend` say to their provider and take from its
answer, and no proof takes an axiom:

- **A reader finds what the application meant, and nothing else.** `Email::to_bytes` has one right answer for each mail,
  stated to the byte. Who reads these bytes by the RFCs 5322, 2045 to 2047, 2183, and 2231 gets the headers of the mail
  in their order and no other, each with the text or the addresses that went in, then each body and each file once and
  in its place, with its type, its name, and its bytes. A file comes back with its content id where the mail has an
  HTML, which shows it; any other file stands there as an attachment without one. A line break of any form in a body
  comes back as CRLF, and the blanks around the `;` of a content type are not told apart. It holds for each mail under
  the rules of "Messages".
- **No text starts a header of its own.** What one header writes has a line break only before the blank that continues
  it, or at its end, whatever a form put into a name, a subject, a header of the application, or the name of a file.
- **The bytes name no hidden recipient.** They are made of what the readers of the mail may see, which has no place for
  a `bcc`. So two mails that differ in it alone have the same bytes.
- **No line of a body ends a part.** A boundary starts by `=_`, and no line of a text or a file starts by `--=_`. Each
  line of a text or a file has at most 76 characters and ends in no blank, and a word that encodes a part of a header
  has at most 75 and holds whole characters, so a server on the way has nothing to cut or to strip.
- **An `Email` breaks no rule of "Messages".** A message that breaks none makes the mail of its parts, and any other one
  gives each of its faults, in the order in which they are told. The type holds as its invariant that its own parts make
  the same mail when they are composed anew. So this is true of a mail out of a queue as well, whatever somebody wrote
  into the store.
- **A later entry counts.** A header, a tag, and an option each take the place of the earlier one of their name, or
  stand behind all others.
- **What a file is called.** The name of an `Attachment` is not empty and not made of dots alone, has at most 200 bytes,
  and holds no `/`, no `\`, and no blank around it. Every character of it is one a reader sees: none is a control
  character, ends a line or a paragraph, or has the property `Default_Ignorable_Code_Point` of Unicode 17, as those have
  that turn the direction of the text. A name that is so already stays as it is.
- **`Mailers::build` leaves no definition out.** It gives a mailer only where the default one is defined and each
  failover names mailers that are defined and are no failover. Then `Mailer::via` leads from each name to what its
  definition says: to its transport, or for a failover to exactly the mailers it names, in their order. A name without a
  definition is a fault. Where it gives no mailer, it tells each fault of the definitions in its order, or, where they
  have none, that the templates of this package do not hold.
- **What an address is.** `Address::parse` and `with_name` have one right answer for each text: the address, or the
  first rule that the text breaks as its fault. The type holds as its invariant that the address stands in its one form,
  with its domain in lower case, and that the name has at most 255 bytes, no control character, and no blank around it.
  Parsing what `to_text` gives is the same address again.
- **A request to SES is signed as AWS documents it.** The header `authorization` is to the byte the one of Signature
  Version 4 for the time, the region, the path, and the body of the request. It covers each header that the request gives
  the signer, `x-amz-date`, and the token of a session where the credentials have one, in the order of their names.
- **Credentials of a role are used before their end, and no longer.** From five minutes before it on the role is asked
  for new ones. A role that gave none is left alone for five seconds, and no longer, also where the clock of the machine
  was set back. Meanwhile what it gave before counts until its end, and not one second more.
- **A token goes to a host that may have it.** A `ContainerEndpoint` holds as its invariant that its URL is one the client
  of HTTP sends a request to, with a host and without a user, and that it goes there over `https`, or over `http` to the
  machine itself or to one of the three addresses where AWS serves the credentials of a container.
- **A region and the name of a role stay where they are put.** A region is one label of a host, so a mail to SES goes to
  `email.<region>.amazonaws.com` and to no other domain. The name of a role is one segment of a path, and neither `.`
  nor `..`.
- **Of what a provider wrote, an error holds one word.** The `code` of a `SendError::Refused` is a word of at most 128
  letters, digits, `.`, `_`, and `-`, and is left out where the provider wrote anything else, so it is no address and no
  sentence. The code of a fault of AWS is exactly the part between the `#` and the `:`.
- **Another try follows one table for each provider.** It says of each code and each status whether the mail is refused
  for good. Where AWS refuses the credentials, another try makes sense for those of a role alone. `SendError::retry`
  gives what the table says, and of several mailers that were asked the soonest try.
- **A hidden recipient stands in one place.** For each mail there is one right body of the request to SES. It names whom
  the mail hides in `Destination.BccAddresses`, and nothing else in it changes with them. A mail whose body another
  provider makes is an `Unsupported`, and nothing is sent.
- **Resend is asked for the whole mail.** For each mail there is one right body of the request to Resend, given what its
  template is written as and the text of its topic. A mail without an option for Resend is refused only where it goes to
  nobody in `to` or another provider makes its body.
- **The text out of an HTML is tidy, whatever the HTML is.** Making it always ends and never panics, and no text of the
  HTML is lost between two tags. The result neither starts nor ends with a line break, no line ends in a blank, at most
  one empty line stands between two others, and no control character of ASCII but the line break is in it.
- **What an HTML hides stays out of the text.** It hides a `head`, a `template`, an `svg`, a `math`, and every element
  with a `hidden`, an `aria-hidden` of `true`, or a `display` of `none` in its `style`, where an `!important` one counts
  before a later one and a comment does not count. The tag of such an element starts the hiding, and nothing is written
  until that element ends, or one around it. A hidden `a` or `b` goes on behind the end of the block around it, since a
  browser opens it again there. What a tag ends is the innermost element that the HTML standard lets it end, at most 500
  open ones up. The proof says this of each tag and each text, one after another.
- **An address behind a link is one to follow.** It is that of an `http` or `https` as a whole, or what stands behind a
  `mailto:` or a `tel:`, and it has no line break in it. A link of any other scheme, such as `javascript:`, or without a
  scheme gives its words alone. The character references of a text and of an attribute are read as the HTML standard
  says, each number and the names of a table for mails. Any other `&` stays as it is.
- **What always ends and never panics.** `#[total]` are every public function of an `Address`, its `FromStr` with them,
  the getters of an `Attachment`, `header` and `tag` of a `Message`, `new` and `with_token` of `AwsCredentials`,
  `with_token` of a `ContainerEndpoint`, and of an `Email` `to_bytes`, `id`, `date`, `from`, `subject`, `reply_to`, `to`,
  `cc`, `bcc`, `body`, `attachments`, `headers`, and `tags`.
- **Laws for the proofs of a caller**, in `lemmas/Laws.antt`. Import them from
  `Rattle.rattlebell__rattlevel_mail.specs.Lemmas.Laws`: `mail_back` says that a reader gets a mail back that is under
  the rules of `IsSendable`, `sendable` that an `Email` with whole parts is under them, `email_back` both of an `Email`
  at once, and `hidden_changes_nothing` that the hidden recipients leave no trace. `address_back`, `addresses_back`,
  `headers_back`, `subject_back`, `encoded_back`, `words_are_whole`, `file_name_back`, `text_body_back`, and
  `file_body_back` say of one part each that a reader gets it back, and `each_fact` says what holds of each line of a
  body. `entry_found` and `names_apart` say that a header, a tag, or an option is found by its name and stands once.
  `hidden_stand_in_bcc_alone`, `host_below_aws`, `role_is_one_segment`, and `code_alone` say of a request to AWS what
  stands above, and `word_lacks` that a word of `is_word` holds no other mark. `line_ends` says what stands around each
  line break of a tidy text, and `decoded_no_longer` that reading its character references makes no text longer.

What it does not show:

- **That `email_back` needs nothing of its caller.** It takes as given that each address and each file in a list of the
  mail holds the invariant of its type, and that each text is made of bytes (`HasWholeParts`). Both are so of every
  value, but the checker tells it only of one that the code takes out of its list.
- **That no two mailers have one name.** `check_names` of `rattlevel_http` tells it and has no contract, so the proof
  holds for whatever it tells. A `Mailers::build` that gives no mailer may thus tell any fault of a name, and only each
  other fault is proven to be one of the definitions.
- **That the text out of an HTML is what a client of mail shows.** The proof says what it looks like and what it leaves
  out, not which words stand in it, nor where a list, a table, or a heading breaks a line. What a tag is called, which
  attributes it has, where it, a comment, and a `script` end, and that none of these is read as a text, is for the
  tests. The text may start with blanks, as a `pre` can.
- **Which option `Message::with` stores.** The proof says what it replaces.
- **What goes over the wire, and how a failover asks.** That a request is sent with the very body and headers that were
  signed, to the host of its URL and to no other behind a redirect, is for the tests, and so is what the client of HTTP
  says of a request without an answer. A failover waits for each of its mailers before it asks the next, which has no
  contract, so the proof says which mailers a failover has and in which order, not that it asks them so.
- **That no redirect stands behind a success.** An answer from another URL than the one that was asked is an
  `Unanswered`. Where the client of an application follows redirects, one that leads back to the same URL cannot be told
  from the answer of the provider, since the client names no redirect it followed. With `redirects: None` in its
  `Settings` it follows none.
- **That the secret and the token are those of the credentials.** `Secret` of `rattlevel_app` states no contract. So the
  proof of a signature, whose every step it says, holds for whatever text the `Secret` shows.
- **What the lock of a role holds.** The rules of the credentials are proven of what one mail decides while it holds the
  lock, not that no other mail changed it before. That the time it decides by is the one of the clock at that moment,
  read again once the role has answered, is for the tests.
- **What is read out of a body.** The derived readers state nothing. So whether the code of a fault, the credentials, or
  the id of a mail is the one that the JSON names is for the tests, and the proof says what becomes of whatever was
  read.
- **What an option says.** `Resend` is proven to see whether a mail has a template and a topic, not what they say: neither
  what the template is written as, with its variables, nor which topic the request names. Of `Email::option` a caller is
  told the error alone, since a contract cannot name the constant `NAME` of a trait here.
- **How a client of mail shows it.** Some read more than the RFCs ask, such as an encoded word within quotes. And a
  header in ASCII comes back as it went in, which a client may read as an encoded word.

## Not here

- No SMTP: a transport over it is a package of its own, over the trait above.
- No attachment from an address on the network, since a URL that came with a request would reach what lies within.
- No address beyond ASCII and no conversion to `xn--`, since no published package holds it.
- No DKIM signature: both providers sign.
- No encryption of a queued mail, whose text the store shows.

## License

Apache License 2.0, see [LICENSE](LICENSE).

[template]: https://rattlebell.com/packages/rattlebell__template
