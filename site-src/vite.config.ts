import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Builds the two glass islands into the deployed folder. The entry is small and
// imports the React island lazily, so a visitor only downloads the heavy chunk
// when the FAQ or the early-access band comes near the viewport.
export default defineConfig({
  // The built entry lives at /assets/glass/, so Vite's preload helper must
  // resolve its CSS and chunks from there rather than from the site root.
  base: '/assets/glass/',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: '../site/assets/glass',
    emptyOutDir: true,
    manifest: true,
    rollupOptions: {
      input: 'src/glass.tsx',
      output: {
        entryFileNames: 'glass-[hash].js',
        chunkFileNames: 'glass-[name]-[hash].js',
        assetFileNames: 'glass-[hash].[ext]',
      },
    },
  },
})
