import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  // Below this path the program serves the build.
  base: '/build/',
  build: { manifest: true, rollupOptions: { input: ['src/main.tsx', 'src/site.css'] } },
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true, origin: 'http://127.0.0.1:5173' },
});
