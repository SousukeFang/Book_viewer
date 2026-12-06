import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  publicDir: false,
  build: {
    outDir: 'dist/renderer',
    target: 'chrome140',
    rolldownOptions: {
      output: {
        // Use the Windows-recognized JavaScript extension for the virtual host.
        assetFileNames: asset => asset.names.some(name => name.endsWith('.mjs'))
          ? 'assets/[name]-[hash].js' : 'assets/[name]-[hash][extname]',
      },
    },
  },
})
