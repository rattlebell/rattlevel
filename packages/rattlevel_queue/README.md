# @rattlebell/rattlevel_queue

Work in the background for the web framework rattlevel: jobs that outlive the request that asked for them, alone, one
after the other, or counted together, the worker that runs them, a schedule of what is to happen at set times, and
workflows that go on over days. A job is a value that a store keeps until a worker hands it to a function of the
application. The store is a trait: one over the database comes with the package, and so do one in memory for tests and
one that runs each job at once. One over Redis and Valkey is in `rattlevel_redis`.

Its public functions state no contract so far and are partial, so a `#[total]` caller cannot call them yet. "What is
proven" says what holds inside. Under 0.x a minor version may break the API.

## Example

```rust
use rattlebell__rattlevel_app::{Application, Commands, Services};
use rattlebell__rattlevel_database::Databases;
use rattlebell__rattlevel_http::{Path, Result, Service, Status};
use rattlebell__rattlevel_queue::{
    commands, queue_names, work_beside_server, DatabaseQueue, Job, JobOptions, Jobs, Queue, QueueSettings, Worker,
    WorkerSettings,
};
use rattlebell__serialize::{Deserialize, Serialize};

queue_names! {
    pub names AppQueues {
        /// What somebody waits for.
        Urgent = "urgent";
        Emails = "emails";
    }
}

#[derive(Serialize, Deserialize)]
struct SendInvoice {
    order: u64,
}

impl Job for SendInvoice {
    const NAME: &'static str = "send-invoice";

    fn options() -> JobOptions {
        JobOptions::new().queue(Emails).attempts(5)
    }
}

async fn send_invoice(job: SendInvoice, orders: Orders, mailer: Mailer) -> Result<()> { … }

async fn pay(Service(queue): Service<Queue>, Path(order): Path<u64>) -> Result<Status> {
    queue.dispatch(SendInvoice { order }).await?;
    Ok(Status::NO_CONTENT)
}

fn jobs() -> Jobs {
    Jobs::new().on(send_invoice)
}

async fn open_queue(databases: Databases) -> Result<Queue> {
    Ok(Queue::open(QueueSettings::new(DatabaseQueue::new(databases)).names::<AppQueues>())?)
}

let services = services
    .value(jobs())
    .value(WorkerSettings::new())
    .single(open_queue)
    .single(Worker::open);
Application::new(router)
    .services(services)
    .commands(Commands::new().join(commands(&jobs())))
    .on_start(work_beside_server) // or the command `queue:work` in processes of its own
```

The tables come with `migrations()`, which stands in the list of the application beside its own migrations.

**Which store.** Take `DatabaseQueue` where a job has to stand or fall with a transaction of the database. Take
`RedisQueue` of `rattlevel_redis` for many short jobs, where the server persists or a job that is lost with it can be
borne. An application can have both, each under a name, as "Queues and connections" says.

## A job runs at least once

**Not exactly once.** A worker that dies within a job leaves nobody who knows how far it came. So the job comes again,
and what it did before that happens twice. This is what a job has to do for that:

- **Say what is to be, not what is to change.** "Set the state of order 7 to paid" may run twice, and "add 10 to the
  balance" may not. Look first whether it is done already, in the same transaction that does it.
- **Give a service from outside a key for what is to happen once**, where it takes one. `Attempt::id()` is the same in
  each attempt at a job.
- **Do one thing in each job.** One that sends 100 mails sends the first 50 again where it breaks at the 51st. One job
  for each mail does not.
- **Hold what has to be looked up**, such as an id, rather than what was found, which may have changed by then.

Two workers never run one job at the same time, as long as their clocks and the store go on: a job belongs to its
worker for a lease, which the worker extends. One that cannot extend it any more, such as after a minute without its
store, drops the job at its next `await`. A job that computes without one is not dropped, which is one more reason for
the rules above.

## A job

- **Its name is what a store keeps**, 1 to 100 lower-case letters, digits, `.`, `-`, and `_`. It stays when the type is
  renamed. A job whose fields change gives a new field `#[serialize(default)]`, or takes a new name while the handler of
  the old one stays until its jobs are done.
- **A job that no longer reads is a failed job with its reason**, never a panic: one without a handler in this version of
  the program, one whose payload does not fit its type, and one that is too large. None of them is tried twice.
- **Its handler** is an async function that takes the job first and services behind it, as a hook of the application
  does. A service that one lacks is told by every start of the application, since `commands(&jobs)` names them. The
  handler takes an `Attempt` too, which says the id of the job and the number of the attempt. Its `Log` names the job in
  each line.
- **What it needs of a request goes into the job.** A handler runs outside of any request, so it can take no scoped
  service, and no trace leads from the request to it.
- **A job is stored as JSON**, readable for everyone who reads the store. So it holds no secret.

| `JobOptions` | Says | Unless it is set |
| --- | --- | --- |
| `queue(Emails)` | the queue it goes to | the `DefaultQueue` |
| `attempts(5)` | how many attempts may begin | 3 |
| `errors(3)` | how many of them may end with an error, one at least | as many as begin |
| `pause(Backoff::steps(..))` | the pause after an error | doubles from 10 seconds up to an hour |
| `deadline(..)` | how long one attempt may take | a minute |
| `window(..)` | how long after its dispatch a further attempt may begin | without an end |

The worker asks its own version of the program for them, so a change holds for the jobs that wait too, but for their
queue.

## Dispatch

```rust
queue.dispatch(SendInvoice { order }).await?;
queue.dispatch(Dispatch::of(RemindGuest { guest }).after(Duration::from_secs(3600)).on_queue(Urgent)).await?;
queue.dispatch(Dispatch::of(BuildReport { day }).unique(day)).await?;
queue.dispatch_all(guests.into_iter().map(|guest| Dispatch::of(Greet { guest })).collect()).await?;
```

| Of a `Dispatch` | Does |
| --- | --- |
| `after(pause)`, `at(time)` | the job begins no earlier |
| `on_queue(Name)` | it goes to this queue in place of that of its options |
| `unique(key)` | it is left out where a job of its name with this key waits or runs |
| `unique_for(key, time)` | the same for the time from now on, also once the first one is over |
| `id(id)` | it has this id of `queue.draw_id()?`, so that it can be made again after an `Err` |

The answer is a `Dispatched`: `Queued`, `AfterCommit`, or `AlreadyThere` where another job holds the key. `dispatch_all`
writes all of its jobs or none. An `Err` says that the store failed, that the job is too large or no JSON, that its
queue is not declared, that no table takes its name, which is empty, longer than 100 bytes, or holds a zero byte, or that
two jobs of one `dispatch_all` have the same id. It says the same of a job that follows this one, before either runs.

**Where the store failed, nobody knows whether the job is there**, since the answer alone may be lost. A dispatch made
again could so write a second job. One with an id of its own does not:

```rust
let id = queue.draw_id()?;
let invoice = || Dispatch::of(SendInvoice { order }).id(id);
if queue.dispatch(invoice()).await.is_err() {
    queue.dispatch(invoice()).await?;
}
```

It adds nothing as long as the first job is in the store, waiting, running, or failed. Once that one is done, the same
id is a new job, unless its key of `unique_for` still lives. So make it again soon, not a day later.

**`AlreadyThere` does not say that a job sees your change.** The one with the key may run already, and may have looked
before you changed something. So a unique job is for what need not be done again so soon. One that has to follow each
change goes without a key.

**With a transaction**, `queue.with(&database)` lets a job stand or fall with the change it tells of:

```rust
database.transaction(|database| async move {
    let order = orders::save(&database, input).await?;
    queue.with(&database).dispatch(SendInvoice { order }).await?;
    Ok(order)
}).await?;
```

- A `DatabaseQueue` on the connection of that database writes the job into the transaction, so both are there or neither
  is. This is the one way that loses no job.
- Any other store, such as `RedisQueue`, gets it after the commit, which is `Dispatched::AfterCommit`. It can still be
  lost where the process ends in between or the store fails then, which the log alone tells.
- Without `with` a job is there at once, and a worker may run it before the commit, when it finds nothing of the change.
- MariaDB from 11.6 on ends a transaction at repeatable read, its default, that asks for a unique key, a batch, or the
  run of a workflow which another one changed since it began to read. `database.retry_transaction` begins it anew, and
  at `IsolationLevel::ReadCommitted` it goes on.

**An event becomes a job** by `Listeners::new().on(queued(|event: &OrderPaid| SendInvoice { order: event.order }))`. The
listener dispatches at once, also within a transaction it does not know of, so fire such an event by `after_commit`.

## Chains and batches

```rust
// One after the other:
let photo = Dispatch::of(FetchPhoto { id }).then(ResizePhoto { id }).then(TellOwner { id });
queue.dispatch(photo.when_failed(TellSupport { id })).await?;

// Side by side:
let pages = (1..=20).map(|page| ImportPage { page });
let batch = pages.fold(Batch::new("import guests"), Batch::add);
let id = queue.dispatch_batch(batch.then(TellImported {}).when_failed(TellSupport {}).at_end(CleanUp {})).await?;
let state = queue.batch(id).await?; // Some(BatchState { total: 20, open: 13, failed: 0, .. })
```

- **A chain** starts each job once the one before it is done. Where one fails for good, `when_failed` starts, and the
  ones behind it do not. They still do once somebody runs the failed one again and it gets done.
- **A batch** runs its jobs in no order, and counts them. `then` starts once all of them are done, `when_failed` with
  the first one that fails, and `at_end` once none is open any more, whatever became of them. Each starts once, and
  belongs to no batch.
- **The first failure cancels a batch**, unless it has `allow_failures()`. With that, `then` waits until each failed job
  was run again and is done.
- **`queue.cancel_batch(id)`** lets no job of the batch begin any more. One that runs goes on, so a long one looks at
  `queue.batch(id)` now and then. Those that wait leave the store, and the `total`, once a worker meets them. So the
  batch ends, and `at_end` starts, only where a worker takes the jobs of their queues.
- **A job adds others to its batch** by `Attempt::batch()` and `queue.add_to_batch(id, jobs)`. The batch has not ended as
  long as that job runs, but it may be cancelled, which is an `Err`. Where the job runs twice, it adds them twice,
  unless each has a `unique_for` key.
- **What follows starts in the same step as the end before it**, so none is lost and none starts twice. It gets nothing
  of what came before: a job that has a result writes it where the next one finds it.
- What follows a job, or a batch, has to fit into `max_payload` together. It cannot be unique, and nothing can follow
  it.
- **With an id of `queue.draw_batch_id()?`**, by `Batch::id`, a batch whose dispatch gave an `Err` can be dispatched
  again, as a job can.
- In a transaction, by `queue.with(&database)`, a cancel or a dispatch into a batch that is there holds up the ends of
  its jobs until the commit. So keep such a transaction short.
- **An ended batch stays** until `queue.prune_batches(before)` or `queue:prune-batches` deletes it, which belongs into
  the schedule.

## Queues and connections

- **A queue is a name**, declared by `queue_names!`, so that a misspelled one does not compile. The `DefaultQueue` is
  always there, behind the others. A worker takes the jobs of the first name first, so the order is the priority: the
  others wait as long as it has some. Work that must not wait goes to a worker of its own, by `--queue`.
- **A connection is a store under a name** of `connection_names!` of `rattlevel_database`, and `queue.on(Reports)` is
  the queue there. A worker runs the jobs of one connection. The settings declare the names beside the stores, so each
  name has to have a store, and no store can stand under another one:

  ```rust
  QueueSettings::new(DatabaseQueue::new(databases.clone()))
      .connection_names::<AppConnections>()
      .connection(Reports, DatabaseQueue::new(databases).on(Reports))
  ```

- `Queue::open` gives every `QueueFault` at once, and so do `Worker::open` for the jobs and `Runs::open` for the
  workflows: two of one name, a name of a wrong form, a name without a store, a queue that nobody declared, a limit of
  zero.

## The worker

It runs beside the server by the hook `work_beside_server`, or in processes of its own by the command `queue:work`. Any
number of them share a store.

| `WorkerSettings` | Says | Unless it is set |
| --- | --- | --- |
| `jobs_at_once(20)` | how many jobs run at a time | 8 |
| `lease(..)` | how soon another worker takes the job of one that died | a minute |
| `look_every(..)` | how long it waits at most to look for jobs again | a second |
| `stop_within(..)` | how long the jobs that run may go on at the stop | 30 seconds |

**What becomes of a job** after an attempt:

| The attempt | The job |
| --- | --- |
| gave `Ok(())` or `Outcome::Done` | is done, and leaves the store |
| gave `Outcome::Again(pause)` | comes again after the pause, and the attempt counts, but no error |
| gave `Outcome::GoOn(pause)` | comes again after the pause for its next part, with its attempts and errors from anew |
| gave `Outcome::NotNow(pause)` | comes again after the pause, as if there had been no attempt |
| gave an `Err` | comes again after the pause of its options, and counts as an error |
| gave an `Err` with a `Retry` | the same, no sooner than after the pause that it names, or fails at once by `Retry::Never` |
| was not done within the deadline | was dropped at its `await`, which counts as an error |
| ended with its process | comes again once the lease is over, and the attempt counts |
| was cut by the stop of the worker | comes again at once, as if there had been no attempt |

It fails once no further attempt may begin: after so many attempts, after so many errors, or behind the window. The
first attempt always begins, however late. `Retry` is that of `rattlevel_app`, so an error of a mail or of an HTTP
client says by itself whether another try makes sense. The pause that a service names is the least one: a short one that
it names each time would else use up all attempts within seconds.

A job that failed with the text of a limit alone, such as `it had 3 attempts and may have 3`, never told an error. Most
likely its worker died within it each time, or no worker had a place for it before its window was over.

- **At the stop** it takes no further job, and those that run have their time. What runs still is dropped and goes back.
  A job that can stop in the middle takes the service `Stopping`. Give the process a little more than `stop_within`
  before it is killed, since the lease of a killed one has to run out first.
- **A panic ends the process**, as everywhere in rattlevel, with all jobs beside it. They come again once their leases
  are over, and the one that panics uses its attempts up and fails. So a handler gives an `Err`.
- **A job shares its thread with others.** One that computes for long hands that to `Handle::spawn_blocking`, since
  neither its deadline nor the stop reaches one that never awaits.
- **A store that fails** does not end the worker, which asks again after a pause that doubles from a second up to half a
  minute.

## Middleware of a job

`through` puts something around the handler of a job, the first one outermost:

```rust
fn jobs() -> Jobs {
    let of_partner = |job: &CallPartner| job.partner.to_string();
    Jobs::new().on(send_invoice).add(
        handler(call_partner)
            .through(NoOverlap::by(of_partner))
            .through(RateLimited::by(move |job: &CallPartner| Limit::new("partner", 60, MINUTE).by(&of_partner(job)))),
    )
}
```

Such a closure names the type of its job, since the compiler does not take it from the handler.

| Middleware | What it does | Service it takes |
| --- | --- | --- |
| `NoOverlap::by(key)` | runs one job at a time of those with one key, `shared()` also across types of jobs | `Locks` |
| `RateLimited::by(limit)` | lets no more jobs through than the limit | `RateLimiter` |
| `PauseAfterErrors::by(limit)` | holds jobs back once so many of them ended with an error | `RateLimiter` |

A job that one of them holds back was not tried: it comes again after a pause, and the attempt does not count. So one
that was never tried is held back for as long as it takes, while one that was tried before fails behind the window of
its `JobOptions`.

- **Put `NoOverlap` before `RateLimited`.** Each job that comes to a limit takes one of it, also one that something
  behind it holds back.
- **The deadline of a job covers its middleware too.** A job that is dropped there tells nobody: `PauseAfterErrors` does
  not count it, so give the call of a service a shorter limit of its own, and the lock of `NoOverlap` stays for up to a
  minute.
- A cache store may lose any entry, and more jobs pass then. What must never happen twice needs a guard of its own.
- An `AtOnceQueue` makes one attempt, so a job that is held back there is an error of its dispatch.

One of your own is a `JobMiddleware<J>`, for one type of job or by `impl<J: Job>` for each. It reads the job, takes
services as a handler does, and decides whether `next.run()` is called: without that no handler runs. `commands(&jobs)`
has the start tell a service that it lacks.

## Failed jobs

A failed job stays in the store with its error until somebody runs it again or forgets it. `queue.failed(before, limit)`
lists them page by page, the last dispatched first, `queue.retry(&ids)` runs some again as if they were dispatched now,
and `queue.forget(&ids)` deletes them. `queue.retry_all()` runs every one again, and `queue.forget_all(before)` deletes
those that failed before a time, or all. Both go page by page, so an `Err` can leave a part done. The commands of the
console are thin over these:

| Command | Does |
| --- | --- |
| `queue:work --queue urgent,emails --jobs 20` | runs jobs until the process is told to stop, or with `--until-empty` until none is due |
| `queue:failed --limit 50` | shows the failed jobs with their errors |
| `queue:retry ID…` or `--all` | runs them again |
| `queue:forget ID…`, `--all`, or `--before 2026-12-23` | deletes them |
| `queue:prune-batches --before 2026-12-23` | deletes the batches that ended before |

Each takes `--connection`. No failed job goes by itself, so forget the old ones now and then: their payloads stand in
the store as long as they do.

## What it tells

The log gets one line for each attempt, under the target `queue`: the name of the job, its id, the number of the
attempt, its queue, how long it took, and the error where it had one. It is `Info` where the attempt went well, `Warn`
where the job comes again after an error, and `Error` where it failed.

**No error, no line, no list of failed jobs, and no `Debug` shows a payload**, since it can be personal. The error is
what `Error::log_text` gives, 4000 bytes at most. So a handler puts nothing personal into an error either.

**What stands in a store is hostile**, since somebody else may write there. A payload is bounded in its size, by
`QueueSettings::max_payload`, and its nesting, 64 deep, before a job is made of it. A row that does not read is a failed
job and holds up no other.

## The schedule

What an application does at set times stands in one list:

```rust
fn schedule() -> Result<Schedule> {
    Ok(Schedule::new()
        .in_zone(time_zone("Europe/Berlin")?)
        .add(Entry::call("prune-exports", Times::daily_at(3, 30), prune_exports).without_overlap().on_one_server())
        .add(Entry::dispatch("weekly-report", Times::weekly_on(Weekday::Monday, 8, 0), || SendReport {}))
        .add(Entry::call("refresh-rates", Times::cron("*/10 8-18 * * mon-fri"), refresh_rates).when(is_open)))
}

async fn open_scheduler(queue: Queue, caller: Caller, handle: Handle, log: Log) -> Result<Scheduler> {
    Scheduler::open(schedule()?, queue, caller, handle, log)
}

application
    .services(services.single(open_scheduler))
    .commands(commands.join(schedule()?.commands()))
    .on_start(schedule_beside_server) // or the command `schedule:work` in a process of its own
```

- **An entry calls a function** with services, as a hook of the application does, in the process of the scheduler. Or it
  **dispatches a job**, which is the better way for what takes long or must not be lost: a call that fails is a line of
  the log, and comes again at its next time alone.
- **Times** are an expression of cron, or a word that builds one: `every_minutes`, `every_hours`, `hourly_at`, `daily_at`,
  `weekly_on`, `monthly_on`. They are those of a clock on the wall in the zone of the entry, or of the schedule, or in
  UTC. Where that clock is set forward or back, `daily_at(2, 30)` comes once on that day too, and `every_minutes(10)` as
  often as the clock shows it.
- **`time_zone(name)` reads the database of the system.** An image of a container often has none, and gets it by the
  package `tzdata`.
- **`when(condition)`** asks an async function with services each time. Of several each has to hold.
- **`without_overlap()`** leaves a time out while the run before still goes on. The scheduler does not see the end of a
  job, so on a dispatch it is a fault of the start. `NoOverlap` around the handler of that job keeps two of them from
  running at once, but leaves none out: each waits for its turn, and where they take longer than the times are apart,
  ever more of them wait. A job that is to be left out runs its work under `Locks::run` in its handler, and is done
  where another one has the lock.
- **With several servers** each of them runs a call, unless it is `on_one_server()`. A dispatch gives one job for each
  time by itself. `without_overlap` and `on_one_server` rest on the service `Locks` of `rattlevel_app`, whose store the
  servers have to share.
- **A time that is missed does not come later.** Where no scheduler runs at 3:30, nothing runs that day. One that was
  held up runs the last time it slept through as soon as it goes on, where no other server has run that already. What
  has to happen after all is a job.
- `Scheduler::open` tells every `QueueFault` at once: an expression that does not read, a time that never comes such as
  the 30th of February, steps such as `every_minutes(7)`, which would end each hour with a shorter one, and two entries
  of one name.

`schedule:work` runs the schedule until the process is told to stop, and `schedule:list` shows each entry with its next
time in its zone. At the stop no entry begins, and those that run have half a minute.

## Workflows

A workflow is work in several steps that waits in between, for days or for somebody, and goes on where it stopped:

```rust
#[derive(Serialize, Deserialize)]
struct CheckOut {
    cart: u64,
}

impl Workflow for CheckOut {
    const NAME: &'static str = "check-out";
    const VERSION: u32 = 1;
}

async fn check_out(input: CheckOut, run: Run, payments: Payments, mailer: Mailer) -> Result<Receipt> {
    let key = run.id();
    let refunds = payments.clone();
    let charge = StepOptions::new().attempts(5).undo(move || async move { refunds.refund(key).await });
    let receipt = run.step_with("charge", charge, || async { payments.charge(key, input.cart).await }).await?;
    if run.signal_within::<Approval>("approved", Duration::from_secs(3 * 86_400)).await?.is_none() {
        return Err(Error::internal("nobody approved the order"));
    }
    run.step("confirm", || async { mailer.confirm(key, input.cart).await.map(|()| true) }).await?;
    Ok(receipt)
}

fn workflows() -> Workflows {
    Workflows::new().on(check_out)
}

fn jobs() -> Jobs {
    Jobs::new().on(send_invoice).join(workflows().jobs())
}

async fn open_runs(databases: Databases, queue: Queue, log: Log) -> Result<Runs> {
    Ok(Runs::open(DatabaseRuns::new(databases), queue, workflows(), log)?)
}

let services = services.value(jobs()).single(open_queue).single(open_runs).single(Worker::open);
let commands = commands(&jobs()).join(Runs::commands());

let id = runs.with(&database).start(CheckOut { cart }).await?;
runs.signal(id, "approved", &Approval { by }).await?;
```

A job drives each run, and the run has its id. So it needs a worker, and an `AtOnceQueue` cannot run it. The function
begins anew in each turn: behind a wait, behind a step that is tried again, and after half a minute of work.

| What | How often it runs |
| --- | --- |
| a step whose result is kept | never again: each later turn gets the result in its place |
| a step whose process dies before that | again, so **a step runs at least once**, as a job does |
| whatever stands outside of a step | in each turn, so it has to come out the same each time |

- **What changes belongs into a step**: the time, a random number, a look into the database, a call of a service.
- **A step that calls something outside gives it a key** that is the same each time, such as `run.id()` with the name of
  the step. The service then charges once, though the step may run twice. One that takes no key is asked first whether it
  is done already.
- **A step has a name**, which stands once in a run, so a loop puts its number into it. One step runs at a time. Its
  result is kept as JSON, a mebibyte at most, and what is larger belongs into a file. `()` has no form as JSON, so work
  without a result gives something small, such as `Ok(true)`.
- **A step that fails is tried again** by its `StepOptions`, 3 attempts of a minute each unless they say otherwise, and
  holds no worker in its pauses. After the last one, or by `Retry::Never`, the run fails. The function does not see that
  error, so work that may take another way gives it as a value.
- **`run.sleep(name, duration)` and `run.sleep_until(name, time)`** wait by the clock of the queue, and hold no worker
  either. The time counts from the first turn that came there.
- **`run.signal::<T>(name)`** waits for what `runs.signal(id, name, &value)` sends, and `signal_within` for so long at
  most. A signal that comes before its wait is there at once. The first one of a name counts, and each further one
  changes nothing, so it can be sent again after an `Err`. The answer of a wait is kept, so a signal that comes after a
  `None` changes nothing.
- **A run holds up to 1000 steps and 1000 signals**, and 32 MiB in all of them.

**A run keeps its version.** A change of the order, the names, or the number of the steps would mislead the runs that
are open. So the changed function is another type with the same `NAME` and the next `VERSION`, and the one before stays
in `workflows()` until `workflow:list` shows none of its runs that is open. Where a function is missing, the job
`workflow.check-out.1` fails and the run stays open. It goes on by `queue:retry` once the function is back.

**An `Err` of the function, or a step that failed for good, undoes the run**, and so does `runs.cancel(id)`. The undo of
each finished step runs, the last step first, as a step `undo <name>` with three attempts at least. Then the run ends as
`Failed` with the error, or as `Cancelled`. This is what it does not do:

- It undoes no step that failed, or whose process died before the result was kept, though that may have done a part. A
  step takes back by itself what it did before its `Err`. What nobody can know, such as whether a charge went through
  whose answer never came, is undone by a step that stands before it, does nothing, and names the undo. That one then
  runs also where there is nothing to take back:

  ```rust
  run.step_with("expect a charge", StepOptions::new().undo(refund), || async { Ok(true) }).await?;
  let receipt = run.step("charge", || async { payments.charge(key, input.cart).await }).await?;
  ```

- An undo knows nothing of the result of its step, so both go by a key that was there before.
- An undo that fails for good ends the run as `Failed` with both errors, and the steps before that one stay as they are.
- A cancel drops nothing: the step that runs goes on to its end, and is undone then.

`runs.find(id)` tells where a run is: `Running`, `Undoing` with the reason, or `Ended` with how and when it did.
`runs.list(before, limit)` gives them page by page. In a transaction, by `runs.with(&database)`, a run begins with it or
not at all, as a job does. Where `runs.start` gives an `Err`, a run that is there already ends as `Failed`, and of one in
a transaction nothing is left.

| Command | Does |
| --- | --- |
| `workflow:list --limit 50` | shows the runs with their states and errors, the last one first |
| `workflow:cancel ID…` | cancels runs |
| `workflow:prune --before 2026-12-23` | deletes the runs that ended before, which belongs into the schedule |

- **A run whose job has failed stays open**: `queue:failed` shows the job, `queue:retry` lets the run go on, and
  `workflow:cancel` has it undone, for which it runs the job again.
- **A run without a job stays open too, and nothing drives it**, such as where the process died in the middle of
  `runs.start`, or after `queue:forget`. `workflow:cancel` ends it as `Failed`, and undoes nothing.
- **A run that nothing can bring to its end**, such as one whose row somebody broke, ends without its undoing:
  `queue:forget` with its id, and then `workflow:cancel`.
- The errors of a run show no input, no result, and no signal. Those that a step gives stand there as they are, so a step
  puts nothing personal into one.

## In a test

```rust
let (store, clock) = (MemoryQueue::new(), TestClock::at(parse_rfc3339("2026-12-24T08:00:00Z")?));
let queue = Queue::open(QueueSettings::new(store.clone()).clock(clock.clone()))?;

queue.dispatch(Dispatch::of(RemindGuest { guest: 7 }).after(Duration::from_secs(3600))).await?;
assert_eq!(store.dispatched::<RemindGuest>().len(), 1);

assert_eq!(worker.run_until_empty().await?.done(), 0);
clock.move_by(Duration::from_secs(3600));
assert_eq!(worker.run_until_empty().await?.done(), 1);
```

- `MemoryQueue` keeps every rule of a store, and tells what was dispatched, by its type, also what followed another job
  once it started. After `refuse(error)` each dispatch gives that error.
- `Worker::run_until_empty` runs what is due, and what becomes due by that, and gives a `Worked` with the counts. Jobs
  that wait for a time are due once the `TestClock` was moved, on which the pauses between attempts go too. Deadlines and
  leases go by the clock of the machine.
- `MemoryRuns` keeps the runs of workflows beside it. A run over days takes a few calls: `run_until_empty`, move the
  clock, and again. A cancel or a signal makes the run due at once.
- `AtOnceQueue` runs each job within its dispatch, for an application in development without a worker. It makes one
  attempt, whose error is that of the dispatch. It keeps no job, so one that is dispatched again with its id runs again.
- In a transaction of a test, `queue.with(&database)` over a `DatabaseQueue` leaves nothing behind either.
- `scheduler.run_due(before)` runs what was due since a time, one entry after the other, by the `TestClock` of the queue
  too, and gives the names of those that ran:

  ```rust
  let before = clock.now();
  clock.move_by(Duration::from_secs(86_400));
  assert_eq!(scheduler.run_due(before).await?, ["prune-exports"]);
  ```

## For the packages built on it

**A package that wants its work done in the background makes a job of its own.** Neither this package nor the core knows
it. It brings the job, its handler, and a list, and the application joins that, as
[`rattlevel_mail`](../rattlevel_mail/README.md) does for a mail, and here a package that keeps an index for the search:

```rust
// In the package:
#[derive(Serialize, Deserialize)]
pub struct IndexPage {
    page: u64,
}

impl Job for IndexPage {
    const NAME: &'static str = "shop-search.index-page";
}

pub fn jobs() -> Jobs {
    Jobs::new().on(index_page)
}

// In the application:
Jobs::new().on(send_invoice).join(rattlevel_mail::jobs()).join(shop_search::jobs())
```

- The name begins with that of the package, so that it meets no job of the application.
- Its handler takes the services of the package, which the start of the application then asks for.
- Its errors carry a `Retry`, by which the worker decides, so the package has no loop of its own around a try.
- What a job holds is composed at the dispatch, where the request is, such as the text of a mail in the language of the
  guest. A large one, such as a mail with its attachments, has to fit `max_payload`.
- A package that listens to an event of the application gives a function that makes a `Dispatch`, for `queued`.

**A store of its own** implements `QueueStore`, whose docs say what each method owes. What they rest on:

- **Each method is one step that happens whole or not at all**, and takes all it needs as arguments: ids, tokens, and
  times among them. So a script of Redis can be one, and one that is sent again after a lost answer changes nothing
  twice: a job whose id is there already counts as written.
- **A job has one time at which it is due.** While it runs, that is the end of its lease. So the job of a worker that
  died comes again by itself, and no store sweeps.
- **The worker decides.** It says by an `End` what becomes of a job, with the counts that hold then, and a store departs
  from it in the two cases of `Ended` alone. Each write names the token of the claim, and changes nothing where the job
  belongs to another one by then.
- **The end of a job is one step with all that it brings**: its key is free, what follows starts, and its batch counts
  it. A store in a server of its own does that there, as the scripts of `RedisQueue` do, for which each follower is an
  element of a list and not a part of one text.
- `hold_queue_store` in `tests/src/stores` of this repository holds a store to all of it, and `hold_queue_races` holds
  one on a server to what callers find that meet there.
- `within` gives the same store in the transaction of a `Database`, for one that lives there. Any other leaves it out.
- `wait` is a pause unless a store knows better. `RedisQueue` wakes a worker by a list, to which a push of a due job
  adds an element.
- A payload in a store may come from anybody: `ClaimOrder::max_payload` says how much of one to give.
- A claim may give fewer jobs than it was asked for: `claim_limit` says how many of the order fit into an answer of so
  many bytes, 1,000 at most.
- `wake` has a job that waits go now, and marks one that runs, so that its next pause is none. The runs of workflows rest
  on it.
- The runs have a trait of their own, `WorkflowStore`, which `hold_run_store` holds a store to. They need not live where
  the jobs do.

`Queue`, `QueueSettings`, `Jobs`, `JobHandler`, `Queued`, `Worker`, `Dispatch`, `Batch`, `Schedule`, `Entry`,
`Scheduler`, `Workflows`, `Runs`, `Run`, `StepOptions`, the stores, and `TestClock` hold closures, connections, an
error, or what a test changes, so they are no values and have neither a comparison nor a `Debug`. Neither have
`NoOverlap`, `RateLimited`, and `PauseAfterErrors`, which hold the closure they were given, and `Next`, which holds the
run of the handler. The `Debug` of a record leaves out what can be personal: the payload of a `NewJob`, a `ClaimedJob`,
or a `Follower`, and of a run the results of its steps, the values of its signals, and its output. So a test that has to
show one prints the field.

## The tables

`jobs` holds a row for each job that waits, runs, or has failed, with those that follow it, `job_keys` one for each
unique key, as the SHA-256 of the job and its key, and `job_batches` one for each batch. A job that is done is gone.
`workflow_runs`, `workflow_steps`, and `workflow_signals` hold the runs of workflows until they are pruned, with the
results and the signals as readable text. Times are in UTC, so a developer can read when a job is due. It works on every
dialect of `rattlevel_query`:

- On PostgreSQL, MySQL, and MariaDB a claim passes over the rows that another worker takes at that moment, by
  `skip locked`.
- SQLite has one writer at a time, so its workers claim one after the other.
- A busy queue on PostgreSQL makes many dead rows. Let `autovacuum` come to `jobs` more often than to a table that only
  grows.
- A row has to fit into one answer of the server, which `rattlevel_postgres` reads up to 16 MiB, so keep `max_payload`
  below that. What is larger than a mebibyte belongs into a file, whose name the job holds.

## What is proven

`bell check`, the verified build of bell, proves this, and no proof takes an axiom:

- **When a pause is over**, be it that of a dispatch, behind an error, or of a `sleep`: at the sum of the pause and the
  time it counts from, in whole microseconds, and at the last microsecond of the year 9999 where the sum lies behind it.
  So a pause never ends before it began.
- **How a time that somebody sets is cut**, such as that of `sleep_until`: it loses what is below a microsecond, and
  nothing else. A job whose time is over by its dispatch, or by the end it waits for, is due at once.
- **How long it is from one time to another**, by which a worker knows how long it can wait: every nanosecond between
  them, and none where the other one is not later.
- **How often a job is tried**, by the counts that its store hands over. Its first attempt begins, however late. A
  further one begins only where fewer attempts than `attempts` count, fewer errors than `errors`, and where the
  `window`, which begins with the dispatch, is not over by then. So a job that errs and comes again is within all three
  when it is due, and one that is claimed behind a limit fails in place of another attempt. A job that fails at a limit
  tells the first one it reached, in this order.
- **What becomes of a job by what its attempt gave**, or by the stop that cut it: what counts from then on, whether it
  is done, comes again, or fails, and when it comes again. A pause that a `Retry` names only ever lengthens that of the
  options.
- **How much of an error is kept**: as much from its start as 4000 bytes hold, and no character is cut in two.
- **What the end of a job brings**: which jobs start behind it, with what each of them carries on, what stays with a
  failed job for its retry, and how its batch counts it. A job behind it starts with its own id, name, queue, and
  payload, once its pause is over or its time has come, counted from that end. In a cancelled batch nothing waits: the
  next job of a chain is due at once, for a claim to drop it, and a job that would come again leaves the store. A job
  that is done although nobody can read what follows it ends as a failed one, with the reason.
- **How a batch counts its jobs.** Each one that comes in is open, and each one that ends is not: a done one takes
  itself out, with the rest of its chain where the store has the next job already, and a failed one takes the rest of
  its chain along. Each count is exact up to 2^63 - 1 jobs, the most a column holds, and the open and the failed ones
  are never more than all of them. A batch with an open job has never ended, and a change of its counts ends it exactly
  where that leaves none open. A failure cancels it exactly where it allows none. Where a database holds counts that do
  not add up, the open jobs win, and the others are made to fit.
- **What a batch starts**: `then` once all of its jobs are done and nobody cancelled it, `when_failed` with a failure,
  and `at_end` once none is open, each of them once.

These are the functions that decide, over values. Left out are:

- how long the pause of the options is after so many errors, which `Backoff` of `rattlevel_app` decides, and how the
  text and the `Retry` are read from an `Err`;
- that a worker drops an attempt at its deadline;
- the stores, those in memory and in a database, so also that they count the attempt of each claim, hand each function
  what they hold, write what it gives, take nothing from a worker that lost its job, and give the job of a dead one to
  another;
- the store in Redis, whose script counts the jobs of a batch by itself;
- which step of a workflow runs again.

The tests hold those.

## Not here

- No steps of one run at the same time, no run within a run, and no second wait for one signal.
- No chain within a chain, and no batch within a batch or a chain.
- No list of the jobs that are done, no metrics, no command that shows how much waits, and no events of the queue.
- No jitter in the pauses, and no job that puts off what was dispatched before it.
- No order: a queue begins the jobs that are due first first, and runs several at a time.

## License

Apache License 2.0, see [LICENSE](LICENSE).
