import { defineConfig } from 'vite';

export default defineConfig({
  base: '/apex-stadium/',
  build: { target: 'es2020', chunkSizeWarningLimit: 900 }
});
