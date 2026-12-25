import { describe } from 'node:test';

import { itJudgesFiles } from './test-root-check.mjs';

const manifest = {
  dependencies: {
    rattlebell__rattlevel_app: { path: '../rattlevel_app' },
    rattlebell__rattlevel_http: { path: '../rattlevel_http' },
    rattlebell__serialize: '^0.1.0',
  },
};

// A checkout with two core packages, each of whose names the package rattlevel gives on. Every test changes a part.
const completeFiles = {
  'packages/rattlevel/rattlebell.json': JSON.stringify(manifest),
  'packages/rattlevel/src/lib.rt': 'pub mod app;\npub mod http;\n',
  'packages/rattlevel/src/app.rt': '#![dialect(Rust)]\n\npub use rattlebell__rattlevel_app::{config, Log};\n',
  'packages/rattlevel/src/http.rt': '#![dialect(Rust)]\n\npub use rattlebell__rattlevel_http::*;\n',
  'packages/rattlevel_app/src/lib.rt': 'mod config;\nmod log;\n\npub use log::Log;\n',
  'packages/rattlevel_app/src/config.rt': '#[macro_export]\nmacro_rules! config {}\n',
  'packages/rattlevel_http/src/lib.rt': 'mod status;\npub mod rules;\n\npub use status::{Reason, Status};\n',
  'examples/tour/src/main.rt': 'config! {}\n',
};

// One test: the check of the complete checkout with these files in place of its own prints these fault lines and no
// other, and accepts it when there is none.
const itJudges = (name, files, faultLines) =>
  itJudgesFiles('check-given-on.mjs', name, { ...completeFiles, ...files }, faultLines);

const lackingFault = (file, name) => `${file}: shows ${name}, which no module of packages/rattlevel gives on`;

const uncalledFault = (file, name) =>
  `${file}: declares the macro ${name}, which nothing in examples/tour/src calls`;

const unreadFault = (file, line) => `${file}: this check does not read the line "${line}"`;

const unshownFault = (file, name) =>
  `${file}: packages/rattlevel/src/lib.rt has no line "pub mod ${name};", so no application reaches this module`;

describe('check-given-on.mjs', () =>
{
  itJudges('accepts names that are given on one by one or by a star', {}, []);

  const unshownCases = [
    { name: 'without a line of its own', lines: '' },
    { name: 'as a private one', lines: 'mod search;\n' },
  ];

  for (const { name, lines } of unshownCases)
  {
    itJudges(
      `refuses a module that src/lib.rt of rattlevel lists ${name}, and takes nothing as given on there`,
      {
        'packages/rattlevel/src/lib.rt': `pub mod app;\npub mod http;\n${lines}`,
        'packages/rattlevel/src/search.rt': '#![dialect(Rust)]\n\npub use rattlebell__rattlevel_app::Search;\n',
        'packages/rattlevel_app/src/lib.rt': 'pub use log::Log;\npub use search::Search;\n',
      },
      [
        unshownFault('packages/rattlevel/src/search.rt', 'search'),
        lackingFault('packages/rattlevel_app/src/lib.rt', 'Search'),
      ],
    );
  }

  itJudges(
    'refuses each name that nothing gives on, also from a group over several lines',
    { 'packages/rattlevel_app/src/lib.rt': 'pub use log::{\n    Log, Logger,\n    Tracer,\n};\npub use word::Word;\n' },
    ['Logger', 'Tracer', 'Word'].map((name) => lackingFault('packages/rattlevel_app/src/lib.rt', name)),
  );

  itJudges(
    'refuses a module of one core package although one of that name in another is given on',
    { 'packages/rattlevel_app/src/lib.rt': 'pub mod rules;\npub use log::Log;\n' },
    [lackingFault('packages/rattlevel_app/src/lib.rt', 'rules')],
  );

  itJudges(
    'takes the longer path below a name for no gift of that name',
    {
      'packages/rattlevel/src/app.rt':
        'pub use rattlebell__rattlevel_app::{config, Log};\npub use rattlebell__rattlevel_app::beasync::join;\n',
      'packages/rattlevel_app/src/lib.rt': 'pub use beasync;\npub use log::Log;\n',
    },
    [lackingFault('packages/rattlevel_app/src/lib.rt', 'beasync')],
  );

  itJudges(
    'takes a whole crate that two core packages show as given on by either',
    {
      'packages/rattlevel_app/src/lib.rt': 'pub use log::Log;\npub use rattlebell__json;\n',
      'packages/rattlevel_http/src/lib.rt': 'pub use rattlebell__json;\n',
    },
    [],
  );

  itJudges(
    'leaves out what is hidden, a core package that another shows, and the names of that one',
    {
      'packages/rattlevel_app/src/lib.rt':
        '#[doc(hidden)]\npub use clock::read_clock;\npub use log::Log;\npub use rattlebell__rattlevel_http;\n' +
        'pub use rattlebell__rattlevel_http::Status;\n',
      'packages/rattlevel_app/src/fields.rt': '#[doc(hidden)]\n#[macro_export]\nmacro_rules! __read_fields {}\n',
    },
    [],
  );

  itJudges(
    'refuses a macro that nothing gives on, and one that the tour calls in a comment alone',
    {
      'packages/rattlevel_app/src/config.rt':
        '#[macro_export]\nmacro_rules! config {}\n\n#[macro_export]\nmacro_rules! sockets {}\n',
      'examples/tour/src/main.rt': '// config! {}\nsockets!(Listening, Stream);\n',
    },
    [
      lackingFault('packages/rattlevel_app/src/config.rt', 'sockets'),
      uncalledFault('packages/rattlevel_app/src/config.rt', 'config'),
    ],
  );

  const deriveFile = 'packages/rattlevel_http/src/models/derive.rt';
  const derive = '#[macro_export]\n#[macro_derive(attributes(database))]\nmacro_rules! Model {}\n';

  itJudges(
    'accepts a derive that stands among others on a struct below the source folder of the tour',
    { [deriveFile]: derive, 'examples/tour/src/guests.rt': '#[derive(Debug, Model)]\nstruct Guest {}\n' },
    [],
  );

  itJudges(
    'refuses a derive whose trait alone the tour names',
    { [deriveFile]: derive, 'examples/tour/src/guests.rt': 'impl Model for Guest {}\n' },
    [uncalledFault(deriveFile, 'Model')],
  );

  itJudges(
    'refuses a line that gives a name on under another one, in a core package and in rattlevel',
    {
      'packages/rattlevel/src/app.rt':
        'pub use rattlebell__rattlevel_app::{config, Log};\npub use rattlebell__serialize as json;\n',
      'packages/rattlevel_app/src/lib.rt': 'pub use log::Log;\npub use log::{Logger as Writer};\n',
    },
    [
      unreadFault('packages/rattlevel/src/app.rt', 'pub use rattlebell__serialize as json;'),
      unreadFault('packages/rattlevel_app/src/lib.rt', 'pub use log::{Logger as Writer};'),
    ],
  );
});
