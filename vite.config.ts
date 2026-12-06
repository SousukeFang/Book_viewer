import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  publicDir: false,
  build: { outDir: 'dist/renderer', target: 'chrome140' },
})
