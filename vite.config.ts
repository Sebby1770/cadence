import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'node:path'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
  server: {
    host: true,
    port: 5173,
  },
  build: {
    rollupOptions: {
      output: {
        // Let route-only libraries stay with their lazy importers. Explicit vendor
        // entries can pull shared helpers into the initial dependency graph.
        manualChunks: {
          'react-core': ['react', 'react-dom', 'react-router-dom'],
          motion: ['framer-motion'],
          dates: ['date-fns'],
          'drag-and-drop': ['@dnd-kit/core'],
        },
      },
    },
  },
})
