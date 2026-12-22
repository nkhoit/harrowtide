import { defineConfig } from 'vite';

// Relative base: the build can be served from any folder of a static host.
export default defineConfig({ base: './', build: { target: 'es2022', chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 }, server: { port: 5173 } });
