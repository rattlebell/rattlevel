// First, since the page comes from the program and not from Vite, which would write this script into it.
import '@vitejs/plugin-react/preamble';

import { createInertiaApp } from '@inertiajs/react';
import type { ComponentType } from 'react';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';

import { Layout } from './Layout';

const pages = import.meta.glob<{ default: ComponentType }>('./pages/**/*.tsx');

createInertiaApp({
  resolve: (name) => {
    const load = pages[`./pages/${name}.tsx`];

    if (load === undefined) {
      throw new Error(`There is no page ${name}.`);
    }

    return load().then((page) => page.default);
  },
  layout: () => Layout,
  // The program writes the title and the rest of the head, on each visit.
  serverHead: true,
  setup({ App, el, props }) {
    createRoot(el).render(createElement(App, props));
  },
});
