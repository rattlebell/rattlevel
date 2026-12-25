import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  // Below this path the program serves the build.
  base: '/build/',
  build: { manifest: true, rollupOptions: { input: ['src/main.tsx', 'src/site.css'] } },
  plugins: [react()],
  // The page comes from the program and its scripts from here, so the browser asks whether that page may load them.
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    origin: 'http://127.0.0.1:5173',
    cors: { origin: 'http://127.0.0.1:8000' },
  },
});
