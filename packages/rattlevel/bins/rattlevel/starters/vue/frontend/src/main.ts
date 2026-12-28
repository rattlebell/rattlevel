import { createInertiaApp } from '@inertiajs/vue3';
import type { DefineComponent } from 'vue';
import { createApp, h } from 'vue';

import Layout from './Layout.vue';

const pages = import.meta.glob<{ default: DefineComponent }>('./pages/**/*.vue');

createInertiaApp({
  resolve: (name) => {
    const load = pages[`./pages/${name}.vue`];

    if (load === undefined) {
      throw new Error(`There is no page ${name}.`);
    }

    return load().then((page) => page.default);
  },
  layout: () => Layout,
  // The program writes the title and the rest of the head, on each visit.
  serverHead: true,
  setup({ App, el, props, plugin }) {
    createApp({ render: () => h(App, props) })
      .use(plugin)
      .mount(el);
  },
});
