import { defineConfig } from 'vite'
export default defineConfig({
  base: './',
  build: {
    target: 'es2023',
    // Small KaTeX fonts must remain local files under the app's font CSP.
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1800,
    rollupOptions: {
      output: {
        entryFileNames: 'assets/[name].js',
        chunkFileNames: 'assets/[name].js',
        // Keep optional diagrams lazy without shipping hundreds of individual plugin files.
        codeSplitting: {
          groups: [{ name: 'mermaid', test: /[\\/](@mermaid-js|mermaid)[\\/]/, maxSize: 2300000 }],
        },
        assetFileNames: (asset) =>
          asset.names.some((n) => n.endsWith('.css'))
            ? 'assets/[name][extname]'
            : 'assets/[name]-[hash][extname]',
      },
    },
  },
})
