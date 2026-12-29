import { defineConfig } from 'vite';

import { plugins } from './vite.plugins.ts';

export default defineConfig({
  // Below this path the program serves the build.
  base: '/build/',
  build: { manifest: true, rollupOptions: { input: ['src/site.css', 'src/main.ts'] } },
  plugins: plugins,
  server: { host: '127.0.0.1', port: 5173, strictPort: true, origin: 'http://127.0.0.1:5173' },
});
