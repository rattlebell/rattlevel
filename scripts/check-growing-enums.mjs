import { readFiles, reportFaults, toBareCode } from './root-check.mjs';

// The public enums without #[non_exhaustive], each as `<package>::<name>`, under the reason it is closed for.
export const closedEnums = [
  // A store, a driver, a transport, or another package has to handle it whole, so a new case has to break the build
  // there.
  'rattlevel_app::Retry',
  'rattlevel_auth::PasswordCheck',
  'rattlevel_database::TlsChoice',
  'rattlevel_database::TransactionEffect',
  'rattlevel_database::TransactionState',
  'rattlevel_http::RequestPath',
  'rattlevel_mail::EmailBody',
  'rattlevel_query::Dialect',
  'rattlevel_query::MySqlParameter',
  'rattlevel_query::Parameters',
  'rattlevel_query::PostgresParameter',
  'rattlevel_query::SqliteParameter',
  'rattlevel_queue::End',
  'rattlevel_queue::Ended',
  'rattlevel_queue::KeyLife',
  'rattlevel_queue::Pushed',
  'rattlevel_queue::RunEnd',
  'rattlevel_queue::RunState',
  'rattlevel_queue::Start',
  'rattlevel_queue::StepState',
  'rattlevel_queue::UndoReason',
  'rattlevel_queue::Woken',

  // A caller only writes it and matches on none, so a new case breaks nobody.
  'rattlevel_database::Hits',
  'rattlevel_database::IsolationLevel',
  'rattlevel_database::KeyOrigin',
  'rattlevel_database::MigrationCommand',
  'rattlevel_database::ParentRow',
  'rattlevel_database::RollBack',
  'rattlevel_database::Timing',
  'rattlevel_mysql::ServerKind',
  'rattlevel_query::Division',
  'rattlevel_query::FrameBound',
  'rattlevel_query::GeometryKind',
  'rattlevel_query::JsonStep',

  // It is complete by its nature, so no case comes.
  'rattlevel_database::Direction',
  'rattlevel_database::FoundOrCreated',
  'rattlevel_http::Scheme',
  'rattlevel_query::ReferenceAction',

  // No caller reaches it, since it is hidden from the docs or stands in a private module.
  'rattlevel_database::KnownOrNot',
  'rattlevel_http::Arity',
  'rattlevel_http::EmailFault',
];

const listFile = 'scripts/check-growing-enums.mjs';

// A public enum with the attributes before it. One in a macro is read too, by the name that stands there.
const publicEnumPattern = /((?:#\[[^\]]*\]\s*)*)\bpub\s+enum\s+(\$?\w+)/gu;

// The public enums that lack the attribute. Bare code has no comments, so none stands between two attributes.
const findClosedEnums = () =>
  readFiles('packages/*/src/**/*.rt').flatMap(({ file, text }) =>
    [...toBareCode(text).matchAll(publicEnumPattern)]
      .filter(([, attributes]) => !/#\[\s*non_exhaustive\s*\]/u.test(attributes))
      .map(([, , name]) => ({ file, name, listedName: `${file.split('/')[1]}::${name}` })),
  );

const findEnumFaults = () =>
{
  const foundEnums = findClosedEnums();
  const countNamesakes = (listedName) => foundEnums.filter((found) => found.listedName === listedName).length;

  const unlistedFaults = foundEnums
    .filter(({ listedName }) => !closedEnums.includes(listedName))
    .map(
      ({ file, name, listedName }) =>
        `${file}: the public enum ${name} lacks #[non_exhaustive]: give it the attribute, ` +
        `or name ${listedName} in closedEnums of ${listFile} under the reason it is closed for`,
    );
  const sharedFaults = foundEnums
    .filter(({ listedName }) => closedEnums.includes(listedName) && countNamesakes(listedName) > 1)
    .map(
      ({ file, name, listedName }) =>
        `${file}: the public enum ${name} is not the only one that ${listedName} in closedEnums of ${listFile} ` +
        'stands for: give it the attribute #[non_exhaustive] or another name',
    );
  const unneededFaults = closedEnums
    .filter((listedName) => countNamesakes(listedName) === 0)
    .map(
      (listedName) =>
        `${listFile}: closedEnums names ${listedName}, but no public enum of that name lacks #[non_exhaustive]: ` +
        'take the entry out',
    );

  return [...unlistedFaults, ...sharedFaults, ...unneededFaults];
};

// The test beside this file imports the list alone.
if (import.meta.main)
{
  reportFaults(findEnumFaults());
}
