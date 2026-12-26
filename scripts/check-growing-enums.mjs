import { readFiles, reportFaults, toBareCode } from './root-check.mjs';

// The public enums without #[non_exhaustive], under the reason each is closed for. An entry is
// `<package>/<path of the module file below src, without .rt>::<name>`, so it stands for one enum.
export const closedEnums = [
  // A store, a driver, a transport, or another package has to handle it whole, so a new case has to break the build
  // there.
  'rattlevel_app/retry::Retry',
  'rattlevel_auth/passwords::PasswordCheck',
  'rattlevel_database/driver/effect::TransactionEffect',
  'rattlevel_database/driver/watch::TransactionState',
  'rattlevel_database/server::TlsChoice',
  'rattlevel_http/request_path::RequestPath',
  'rattlevel_mail/email::EmailBody',
  'rattlevel_query/dialect::Dialect',
  'rattlevel_query/value/parameter::MySqlParameter',
  'rattlevel_query/value/parameter::Parameters',
  'rattlevel_query/value/parameter::PostgresParameter',
  'rattlevel_query/value/parameter::SqliteParameter',
  'rattlevel_queue/follow::Start',
  'rattlevel_queue/store::End',
  'rattlevel_queue/store::Ended',
  'rattlevel_queue/store::Pushed',
  'rattlevel_queue/store::Woken',
  'rattlevel_queue/unique::KeyLife',
  'rattlevel_queue/workflow/store::RunEnd',
  'rattlevel_queue/workflow/store::RunState',
  'rattlevel_queue/workflow/store::StepState',
  'rattlevel_queue/workflow/store::UndoReason',

  // A caller only writes it and matches on none, so a new case breaks nobody.
  'rattlevel_database/migrations/plan::MigrationCommand',
  'rattlevel_database/migrations/plan::RollBack',
  'rattlevel_database/models/events::Timing',
  'rattlevel_database/models/factory/related::ParentRow',
  'rattlevel_database/models/key::KeyOrigin',
  'rattlevel_database/models/search/engine::Hits',
  'rattlevel_database/step::IsolationLevel',
  'rattlevel_mysql/server::ServerKind',
  'rattlevel_query/literal::JsonStep',
  'rattlevel_query/schema/kind::GeometryKind',
  'rattlevel_query/tree/call::FrameBound',
  'rattlevel_query/tree::Division',
  'rattlevel_sqlite/config::Journal',

  // It is complete by its nature, so no case comes.
  'rattlevel_database/migrations/migration::Direction',
  'rattlevel_database/models/model/find_or_create::FoundOrCreated',
  'rattlevel_http/request::Scheme',
  'rattlevel_query/schema/foreign_key::ReferenceAction',

  // No caller reaches it, since it is hidden from the docs or stands in a private module.
  'rattlevel_database/models/condition::KnownOrNot',
  'rattlevel_http/routing/pattern::Arity',
  'rattlevel_http/text_form::EmailFault',
];

const listFile = 'scripts/check-growing-enums.mjs';

// A public enum with the attributes before it. One in a macro is read too, by the name that stands there.
const publicEnumPattern = /((?:#\[[^\]]*\]\s*)*)\bpub\s+enum\s+(\$?\w+)/gu;

const buildEnumKey = (file, name) => `${file.replace(/^packages\/(\w+)\/src\/(.+)\.rt$/u, '$1/$2')}::${name}`;

// The public enums that lack the attribute. Bare code has no comments, so none stands between two attributes.
const findClosedEnums = () =>
  readFiles('packages/*/src/**/*.rt').flatMap(({ file, text }) =>
    [...toBareCode(text).matchAll(publicEnumPattern)]
      .filter(([, attributes]) => !/#\[\s*non_exhaustive\s*\]/u.test(attributes))
      .map(([, , name]) => ({ file, name, enumKey: buildEnumKey(file, name) })),
  );

const findEnumFaults = () =>
{
  const foundEnums = findClosedEnums();
  const foundKeys = foundEnums.map(({ enumKey }) => enumKey);

  const unlistedFaults = foundEnums
    .filter(({ enumKey }) => !closedEnums.includes(enumKey))
    .map(
      ({ file, name, enumKey }) =>
        `${file}: the public enum ${name} lacks #[non_exhaustive]: give it the attribute, ` +
        `or name ${enumKey} in closedEnums of ${listFile} under the reason it is closed for`,
    );
  const unneededFaults = closedEnums
    .filter((enumKey) => !foundKeys.includes(enumKey))
    .map(
      (enumKey) =>
        `${listFile}: closedEnums names ${enumKey}, but no public enum of that name lacks #[non_exhaustive]: ` +
        'take the entry out',
    );

  return [...unlistedFaults, ...unneededFaults];
};

// The test beside this file imports the list alone.
if (import.meta.main)
{
  reportFaults(findEnumFaults());
}
