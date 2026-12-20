import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';

// A static site: relative paths so it works from any folder (GitHub Pages serves it under /<repo>/).
export default defineConfig({
  root: path.resolve(import.meta.dirname),
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist'),
    emptyOutDir: true,
  },
  server: { port: 5173 },
  preview: { port: 4173 },
});
