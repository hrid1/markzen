import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    lib: {
      entry: 'src/main.ts',
      name: 'MarkzenWidget',
      formats: ['iife'],
      fileName: () => 'markzen.js',
    },
    target: 'es2022',
  },
});
