import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  // The program serves the files of `public` as they stand, so the stylesheet keeps its name, and the others stay.
  build: {
    outDir: '../public',
    emptyOutDir: false,
    rollupOptions: { input: 'src/site.css', output: { assetFileNames: '[name][extname]' } },
  },
  plugins: [tailwindcss()],
});
