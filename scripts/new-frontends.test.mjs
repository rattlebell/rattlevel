import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { findManifestFaults, findNamedUrls } from './new-frontends.mjs';

const tailwind = { '@tailwindcss/vite': '4.0.0', tailwindcss: '4.0.0' };

const reactManifest = {
  scripts: { build: 'tsc && vite build' },
  dependencies: { react: '19.0.0' },
  devDependencies: { typescript: '7.0.0', vite: '8.0.0' },
};

const vueManifest = {
  scripts: { build: 'vue-tsc && vite build' },
  dependencies: { vue: '3.0.0' },
  devDependencies: { typescript: '6.0.0', vite: '8.0.0' },
};

const withTailwind = (manifest) => ({ ...manifest, devDependencies: { ...tailwind, ...manifest.devDependencies } });

const agreeingManifests = {
  templates_tailwind: { scripts: { build: 'vite build' }, devDependencies: { ...tailwind, vite: '8.0.0' } },
  react: reactManifest,
  react_tailwind: withTailwind(reactManifest),
  vue: vueManifest,
  vue_tailwind: withTailwind(vueManifest),
};

// Each manifest has the name of its project, as `new` writes it.
const judge = (manifests) =>
  findManifestFaults(
    Object.entries({ ...agreeingManifests, ...manifests }).map(([name, manifest]) =>
    {
      const [frontend, styles = 'plain'] = name.split('_');

      return { name, frontend, styles, manifest: { ...manifest, name: `${name}-frontend` } };
    }),
  );

const buildTailwindFault = (frontend) =>
  `the package.json of ${frontend} with Tailwind is not the plain one and @tailwindcss/vite and tailwindcss`;

describe('findManifestFaults', () =>
{
  it('takes a second version of TypeScript, and no fault of manifests that agree', () =>
  {
    assert.deepEqual(judge({}), []);
  });

  it('refuses a manifest with Tailwind that differs in a script', () =>
  {
    const manifest = withTailwind({ ...reactManifest, scripts: { build: 'vite build' } });

    assert.deepEqual(judge({ react_tailwind: manifest }), [buildTailwindFault('react')]);
  });

  it('refuses a package that the plain manifest lacks', () =>
  {
    const manifest = withTailwind({ ...vueManifest, dependencies: { ...vueManifest.dependencies, pinia: '3.0.0' } });

    assert.deepEqual(judge({ vue_tailwind: manifest }), [buildTailwindFault('vue')]);
  });

  it('refuses a manifest with Tailwind that lacks its packages', () =>
  {
    assert.deepEqual(judge({ react_tailwind: reactManifest }), [buildTailwindFault('react')]);
  });

  it('refuses a second version of any other package', () =>
  {
    const newerVite = { ...vueManifest, devDependencies: { ...vueManifest.devDependencies, vite: '8.1.0' } };

    assert.deepEqual(judge({ vue: newerVite, vue_tailwind: withTailwind(newerVite) }), [
      'vite takes one version in every project, not 8.0.0 in templates_tailwind, 8.0.0 in react, ' +
        '8.0.0 in react_tailwind, 8.1.0 in vue, 8.1.0 in vue_tailwind',
    ]);
  });
});

describe('findNamedUrls', () =>
{
  it('gives each address from where the stylesheet stands, but for what it holds itself', () =>
  {
    const stylesheet =
      'a{background:url(/public/a.png)}b{background:url("b.png")}' +
      "c{background:url( 'c d.png' )}d{background:url(data:image/png;base64,AA==)}e{filter:url(#blur)}";

    assert.deepEqual(findNamedUrls(stylesheet, 'http://127.0.0.1/public/site.css'), [
      'http://127.0.0.1/public/a.png',
      'http://127.0.0.1/public/b.png',
      'http://127.0.0.1/public/c%20d.png',
    ]);
  });
});
