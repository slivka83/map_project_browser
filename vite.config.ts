import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    // The only chunk above Vite's default warning is the lazy-loaded 3D scene
    // (Three.js + react-three-fiber). It is intentionally not part of the
    // initial bundle; the entry chunk stays far below the default threshold.
    chunkSizeWarningLimit: 1000,
  },
});
