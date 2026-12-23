import { globSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const SECTION_HEADING = '## The packages';

// The lines of README.md from the heading of the section up to the next heading of its level; empty without the
// section.
const findPackagesSection = (readme) =>
{
  const lines = readme.split('\n');
  const start = lines.indexOf(SECTION_HEADING);

  if (start === -1)
  {
    return '';
  }

  const following = lines.slice(start + 1);
  const end = following.findIndex((line) => line.startsWith('## '));

  return following.slice(0, end === -1 ? following.length : end).join('\n');
};

// The packages under the root that the section does not link, in the order of their names.
const findUnlinkedPackages = (root) =>
{
  const section = findPackagesSection(readFileSync(join(root, 'README.md'), 'utf8'));

  return globSync('packages/*/', { cwd: root })
    .map((folder) => basename(folder))
    .sort()
    .filter((name) => !section.includes(`](packages/${name}/README.md)`));
};

const checkPackageLinks = () =>
{
  if (process.argv.length !== 3)
  {
    console.error('check-package-links.mjs: usage: node scripts/check-package-links.mjs <root>, the checkout');
    process.exitCode = 1;

    return;
  }

  const names = findUnlinkedPackages(process.argv[2]);

  for (const name of names)
  {
    console.error(`packages/${name}: "The packages" in README.md does not link packages/${name}/README.md`);
  }

  if (names.length > 0)
  {
    process.exitCode = 1;
  }
};

checkPackageLinks();
