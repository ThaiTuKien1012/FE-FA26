import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(({ command, isPreview }) => {
  return {
    // Independent of NODE_ENV/mode: build and preview must never enable fast sessions.
    define: { 'import.meta.env.SESSION_DEV_SERVER': JSON.stringify(command === 'serve' && !isPreview) },
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      port: 3000,
      proxy: {
        '/api': {
          target: process.env.PASPM_DEV_API_TARGET || 'http://localhost:8080',
          changeOrigin: Boolean(process.env.PASPM_DEV_API_TARGET),
        },
      },
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
