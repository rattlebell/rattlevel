import { resolve } from 'node:path';

import tailwindcss from '@tailwindcss/vite';
import type { Plugin } from 'vite';
import { defineConfig } from 'vite';

// Tailwind has Vite watch the templates that it found when it last ran, and no new one. The folder brings those too.
const newTemplates: Plugin = {
  name: 'new-templates-for-tailwind',
  buildStart() {
    this.addWatchFile(resolve(import.meta.dirname, '../views'));
  },
};

export default defineConfig({
  // Below this path the program serves the folder `public`.
  base: '/public/',
  build: {
    outDir: '../public',
    // The folder holds your own files too.
    emptyOutDir: false,
    rollupOptions: {
      input: 'src/site.css',
      output: {
        // The layout names the stylesheet, so that one keeps its name. What it names itself, such as an image, goes into
        // a folder of its own, where it takes the place of no file of yours.
        assetFileNames: ({ names }) => (names.includes('site.css') ? 'site.css' : 'built/[name]-[hash][extname]'),
      },
    },
  },
  plugins: [tailwindcss(), newTemplates],
});
